import { NotificationType } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { notificationService } from "../notification/notification.service";
import {
  ICreateRentalRequest,
  IUpdateRequestStatus,
} from "./rental-request.interface";

export const RentalRequestService = {
  // TENANT: Create a new request
  createRequest: async (tenantId: string, payload: ICreateRentalRequest) => {
    const property = await prisma.property.findUnique({
      where: { id: payload.propertyId },
      select: { id: true, title: true, landlordId: true },
    });

    if (!property) {
      throw new Error("Property not found");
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
      throw new Error("Rental request not found");
    }

    if (request.property.landlordId !== landlordId) {
      throw new Error("Unauthorized: You do not own this property");
    }

    return await prisma.rentalRequest.update({
      where: { id: requestId },
      data: { status: payload.status },
    });
  },

  // TENANT: Get all rental requests for logged-in tenant
  getTenantRequests: async (tenantId: string) => {
    return await prisma.rentalRequest.findMany({
      where: {
        tenantId,
      },
      include: {
        property: true,
        payment: true, // <-- ADDED THIS: Now the frontend will receive the payment status!
      },
      orderBy: {
        createdAt: "desc",
      },
    });
  },
};
