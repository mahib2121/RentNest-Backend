import httpStatus from "http-status";
import {
  NotificationType,
  PropertyStatus,
  RentalRequestStatus,
} from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import AppError from "../../utils/AppError";
import { notificationService } from "../notification/notification.service";
import {
  ICreateRentalRequest,
  IUpdateRequestStatus,
} from "./rental-request.interface";

// Which statuses a landlord may move a request to, from each status.
// CONFIRMED is only ever set by the Stripe webhook after a successful payment.
const LANDLORD_TRANSITIONS: Partial<
  Record<RentalRequestStatus, RentalRequestStatus[]>
> = {
  [RentalRequestStatus.PENDING]: [
    RentalRequestStatus.APPROVED,
    RentalRequestStatus.REJECTED,
  ],
};

// A tenant may cancel until the rental is paid for.
const TENANT_CANCELLABLE: RentalRequestStatus[] = [
  RentalRequestStatus.PENDING,
  RentalRequestStatus.APPROVED,
];

export const RentalRequestService = {
  // TENANT: Create a new request
  createRequest: async (tenantId: string, payload: ICreateRentalRequest) => {
    const property = await prisma.property.findUnique({
      where: { id: payload.propertyId },
      select: {
        id: true,
        title: true,
        landlordId: true,
        availabilityStatus: true,
      },
    });

    if (!property) {
      throw new AppError(httpStatus.NOT_FOUND, "Property not found");
    }

    if (property.availabilityStatus !== PropertyStatus.AVAILABLE) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "This property is not available for rent",
      );
    }

    const openRequest = await prisma.rentalRequest.findFirst({
      where: {
        propertyId: property.id,
        tenantId,
        status: {
          in: [RentalRequestStatus.PENDING, RentalRequestStatus.APPROVED],
        },
      },
      select: { id: true },
    });

    if (openRequest) {
      throw new AppError(
        httpStatus.CONFLICT,
        "You already have an open request for this property",
      );
    }

    const request = await prisma.rentalRequest.create({
      data: {
        ...payload,
        tenantId,
      },
      include: {
        tenant: { select: { id: true, name: true } },
      },
    });

    // Notify the landlord instantly (saved to DB + pushed via Pusher)
    await notificationService.notify({
      userId: property.landlordId,
      type: NotificationType.RENTAL_REQUEST_CREATED,
      title: "New rental request",
      message: `${request.tenant.name} requested to rent "${property.title}".`,
      data: {
        rentalRequestId: request.id,
        propertyId: property.id,
        tenantId,
      },
    });

    return request;
  },

  // LANDLORD: Get all requests for their properties
  getLandlordRequests: async (landlordId: string, status?: any) => {
    const whereCondition: any = {
      property: {
        landlordId: landlordId,
      },
    };

    if (status) {
      whereCondition.status = status;
    }

    return await prisma.rentalRequest.findMany({
      where: whereCondition,
      include: {
        property: true,
        tenant: {
          select: { id: true, name: true, email: true }, // Don't expose passwords
        },
      },
      orderBy: { createdAt: "desc" },
    });
  },

  // LANDLORD: Approve or Reject a request
  updateRequestStatus: async (
    landlordId: string,
    requestId: string,
    payload: IUpdateRequestStatus,
  ) => {
    const request = await prisma.rentalRequest.findUnique({
      where: { id: requestId },
      include: { property: true },
    });

    if (!request) {
      throw new AppError(httpStatus.NOT_FOUND, "Rental request not found");
    }

    if (request.property.landlordId !== landlordId) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "Unauthorized: You do not own this property",
      );
    }

    const allowed = LANDLORD_TRANSITIONS[request.status] ?? [];
    if (!allowed.includes(payload.status)) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `Cannot change a ${request.status} request to ${payload.status}`,
      );
    }

    const isApproval = payload.status === RentalRequestStatus.APPROVED;

    if (
      isApproval &&
      request.property.availabilityStatus !== PropertyStatus.AVAILABLE
    ) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "This property is no longer available",
      );
    }

    const { updated, autoRejected } = await prisma.$transaction(async (tx) => {
      // Guard against two approvals racing: only update if still PENDING.
      const { count } = await tx.rentalRequest.updateMany({
        where: { id: requestId, status: request.status },
        data: { status: payload.status },
      });

      if (count === 0) {
        throw new AppError(
          httpStatus.CONFLICT,
          "This request was changed by someone else. Please refresh.",
        );
      }

      let autoRejected: { id: string; tenantId: string }[] = [];

      if (isApproval) {
        const alreadyApproved = await tx.rentalRequest.count({
          where: {
            propertyId: request.propertyId,
            id: { not: requestId },
            status: {
              in: [
                RentalRequestStatus.APPROVED,
                RentalRequestStatus.CONFIRMED,
              ],
            },
          },
        });

        if (alreadyApproved > 0) {
          throw new AppError(
            httpStatus.CONFLICT,
            "Another request for this property is already approved",
          );
        }

        // One tenant per property: reject everyone else who is still waiting.
        autoRejected = await tx.rentalRequest.findMany({
          where: {
            propertyId: request.propertyId,
            id: { not: requestId },
            status: RentalRequestStatus.PENDING,
          },
          select: { id: true, tenantId: true },
        });

        if (autoRejected.length) {
          await tx.rentalRequest.updateMany({
            where: { id: { in: autoRejected.map((r) => r.id) } },
            data: { status: RentalRequestStatus.REJECTED },
          });
        }
      }

      const updated = await tx.rentalRequest.findUniqueOrThrow({
        where: { id: requestId },
      });

      return { updated, autoRejected };
    });

    const title = request.property.title;

    await Promise.all([
      notificationService.notify(
        isApproval
          ? {
              userId: request.tenantId,
              type: NotificationType.REQUEST_APPROVED,
              title: "Rental request approved",
              message: `Your request for "${title}" was approved. You can now complete the payment.`,
              data: { rentalRequestId: requestId, propertyId: request.propertyId },
            }
          : {
              userId: request.tenantId,
              type: NotificationType.REQUEST_REJECTED,
              title: "Rental request rejected",
              message: `Your request for "${title}" was rejected.`,
              data: { rentalRequestId: requestId, propertyId: request.propertyId },
            },
      ),
      ...autoRejected.map((r) =>
        notificationService.notify({
          userId: r.tenantId,
          type: NotificationType.REQUEST_REJECTED,
          title: "Rental request rejected",
          message: `"${title}" has been rented to another tenant.`,
          data: { rentalRequestId: r.id, propertyId: request.propertyId },
        }),
      ),
    ]);

    return updated;
  },

  // TENANT: Cancel their own request (before payment)
  cancelRequest: async (tenantId: string, requestId: string) => {
    const request = await prisma.rentalRequest.findUnique({
      where: { id: requestId },
      include: {
        property: { select: { id: true, title: true, landlordId: true } },
        tenant: { select: { name: true } },
      },
    });

    if (!request || request.tenantId !== tenantId) {
      throw new AppError(httpStatus.NOT_FOUND, "Rental request not found");
    }

    if (!TENANT_CANCELLABLE.includes(request.status)) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `A ${request.status} request cannot be cancelled`,
      );
    }

    const { count } = await prisma.rentalRequest.updateMany({
      where: { id: requestId, status: request.status },
      data: { status: RentalRequestStatus.CANCELLED },
    });

    if (count === 0) {
      throw new AppError(
        httpStatus.CONFLICT,
        "This request was changed by someone else. Please refresh.",
      );
    }

    await notificationService.notify({
      userId: request.property.landlordId,
      type: NotificationType.REQUEST_CANCELLED,
      title: "Rental request cancelled",
      message: `${request.tenant.name} cancelled their request for "${request.property.title}".`,
      data: { rentalRequestId: requestId, propertyId: request.property.id },
    });

    return prisma.rentalRequest.findUniqueOrThrow({ where: { id: requestId } });
  },

  // TENANT: Get all rental requests for logged-in tenant
  getTenantRequests: async (tenantId: string) => {
    return await prisma.rentalRequest.findMany({
      where: {
        tenantId,
      },
      include: {
        property: true,
        payment: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });
  },
};
