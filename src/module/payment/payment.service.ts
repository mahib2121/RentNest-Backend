// import {
//   PaymentMethod,
//   PaymentProvider,
//   PaymentStatus,
// } from "../../../generated/prisma/enums";
// import config from "../../config";
// import { prisma } from "../../lib/prisma";
// import { stripe } from "../../lib/stripe";
// import AppError from "../../utils/AppError";
// import HttpStatus from "http-status";

// const createCheckout = async (
//   payload: { rentalRequestId: string },
//   authUser: any,
// ) => {
//   const rentalRequest = await prisma.rentalRequest.findUnique({
//     where: {
//       id: payload.rentalRequestId,
//       tenantId: authUser.id,
//     },
//     include: {
//       property: true,
//     },
//   });

//   if (!rentalRequest) {
//     throw new AppError(
//       HttpStatus.NOT_FOUND,
//       "Rental request not found or unauthorized",
//     );
//   }

//   const property = rentalRequest.property;

//   // 2. Create the Checkout Session with dynamic price from the Property
//   const unitAmount = Math.round(Number(property.rentPrice) * 100);

//   const session = await stripe.checkout.sessions.create({
//     line_items: [
//       {
//         price_data: {
//           currency: "bdt",
//           product_data: {
//             name: `Rent for Property: ${property.title}`,
//             description: `${rentalRequest.durationMonths} months lease starting ${rentalRequest.moveInDate.toDateString()}`,
//           },
//           unit_amount: unitAmount,
//         },
//         quantity: 1,
//       },
//     ],
//     mode: "payment",
//     customer_email: authUser.email,
//     payment_method_types: ["card"],
//     success_url: `${config.app_url}/payment?success=true`,
//     cancel_url: `${config.app_url}/payment/cancel`,
//     metadata: {
//       tenantId: authUser.id,
//       rentalRequestId: rentalRequest.id,
//       propertyId: property.id,
//     },
//   });

//   // 3. Create a pending Payment record in your database
//   await prisma.payment.create({
//     data: {
//       transactionId: session.id,
//       rentalRequestId: rentalRequest.id,
//       amount: property.rentPrice,
//       method: PaymentMethod.CARD,
//       provider: PaymentProvider.STRIPE,
//       status: PaymentStatus.PENDING,
//     },
//   });

//   return {
//     paymentUrl: session.url,
//   };
// };

// // Placeholder for webhook handling (to update the Payment status to PAID)
// const handleWebhook = async (payload: Buffer, signature: string) => {
//   const endpointSecret = config.stripe_webhook_secret;
//   const event = stripe.webhooks.constructEvent(
//     payload,
//     signature,
//     endpointSecret as string,
//   );

//   switch (event.type) {
//     case "checkout.session.completed":
//       const session = event.data.object as any;

//       await prisma.payment.update({
//         where: { transactionId: session.id },
//         data: {
//           status: PaymentStatus.SUCCESS,
//           paidAt: new Date(),
//         },
//       });
//       break;
//     default:
//       console.log(`Unhandled event type ${event.type}.`);
//   }
// };

// const getAllPayments = async () => {
//   const result = await prisma.payment.findMany({
//     include: {
//       rentalRequest: {
//         include: {
//           tenant: {
//             select: {
//               id: true,
//               name: true,
//               email: true,
//             },
//           },
//           property: {
//             select: {
//               id: true,
//               title: true,
//               rentPrice: true,
//             },
//           },
//         },
//       },
//     },
//     orderBy: {
//       createdAt: "desc",
//     },
//   });

//   return result;
// };

// export const paymentService = {
//   createCheckout,
//   handleWebhook,
//   getAllPayments,
// };

import {
  NotificationType,
  PaymentMethod,
  PaymentProvider,
  PaymentStatus,
  PropertyStatus,
  RentalRequestStatus,
} from "../../../generated/prisma/enums";
import { notificationService } from "../notification/notification.service";

import config from "../../config";
import { prisma } from "../../lib/prisma";
import { stripe } from "../../lib/stripe";
import AppError from "../../utils/AppError";
import HttpStatus from "http-status";

/**
 * Create Stripe Checkout Session
 */
const createCheckout = async (
  payload: { rentalRequestId: string },
  authUser: any,
) => {
  // 1. Find rental request belonging to logged-in tenant
  const rentalRequest = await prisma.rentalRequest.findUnique({
    where: {
      id: payload.rentalRequestId,
      tenantId: authUser.id,
    },
    include: {
      property: true,
    },
  });

  if (!rentalRequest) {
    throw new AppError(
      HttpStatus.NOT_FOUND,
      "Rental request not found or unauthorized",
    );
  }

  // 2. Payment is only allowed after landlord approval
  if (rentalRequest.status !== "APPROVED") {
    throw new AppError(
      HttpStatus.BAD_REQUEST,
      "Payment is only available for approved rental requests",
    );
  }

  const property = rentalRequest.property;

  // 3. Check if payment already exists
  const existingPayment = await prisma.payment.findUnique({
    where: {
      rentalRequestId: rentalRequest.id,
    },
  });

  // 4. Don't allow payment again if already successful
  if (existingPayment?.status === PaymentStatus.SUCCESS) {
    throw new AppError(
      HttpStatus.BAD_REQUEST,
      "Payment has already been completed for this rental request",
    );
  }

  // 5. Calculate amount dynamically from property rent
  const unitAmount = Math.round(Number(property.rentPrice) * 100);

  // 6. Create Stripe Checkout Session
  const session = await stripe.checkout.sessions.create({
    line_items: [
      {
        price_data: {
          currency: "bdt",

          product_data: {
            name: `Rent for Property: ${property.title}`,

            description:
              `${rentalRequest.durationMonths} months lease ` +
              `starting ${rentalRequest.moveInDate.toDateString()}`,
          },

          unit_amount: unitAmount,
        },

        quantity: 1,
      },
    ],

    mode: "payment",

    customer_email: authUser.email,

    payment_method_types: ["card"],

    success_url: `http://localhost:3000/payment?success=true`,

    cancel_url: `http://localhost:3000/payment/cancel`,

    metadata: {
      tenantId: authUser.id,
      rentalRequestId: rentalRequest.id,
      propertyId: property.id,
    },
  });

  if (!session.url) {
    throw new AppError(
      HttpStatus.INTERNAL_SERVER_ERROR,
      "Stripe checkout URL was not created",
    );
  }

  // 7. Create or update Payment record
  if (existingPayment) {
    // Existing payment is PENDING
    // Reuse the same Payment row and update Stripe session ID
    await prisma.payment.update({
      where: {
        rentalRequestId: rentalRequest.id,
      },

      data: {
        transactionId: session.id,
        amount: property.rentPrice,
        method: PaymentMethod.CARD,
        provider: PaymentProvider.STRIPE,
        status: PaymentStatus.PENDING,
        paidAt: null,
      },
    });
  } else {
    // First payment attempt
    await prisma.payment.create({
      data: {
        transactionId: session.id,
        rentalRequestId: rentalRequest.id,
        amount: property.rentPrice,
        method: PaymentMethod.CARD,
        provider: PaymentProvider.STRIPE,
        status: PaymentStatus.PENDING,
      },
    });
  }

  return {
    paymentUrl: session.url,
  };
};

/**
 * Stripe Webhook
 */
const handleWebhook = async (payload: Buffer, signature: string) => {
  const endpointSecret = config.stripe_webhook_secret;

  if (!endpointSecret) {
    throw new AppError(
      HttpStatus.INTERNAL_SERVER_ERROR,
      "Stripe webhook secret is not configured",
    );
  }

  const event = stripe.webhooks.constructEvent(
    payload,
    signature,
    endpointSecret,
  );

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as any;

      const rentalRequestId = session.metadata?.rentalRequestId;

      if (!rentalRequestId) {
        console.error("Rental request ID missing from Stripe metadata");
        break;
      }

      const existing = await prisma.payment.findUnique({
        where: { transactionId: session.id },
      });

      // Stripe can deliver the same event more than once; only act the first time.
      if (!existing || existing.status === PaymentStatus.SUCCESS) {
        break;
      }

      // Payment → SUCCESS, Request → CONFIRMED, Property → RENTED, all or nothing.
      const rental = await prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { transactionId: session.id },
          data: {
            status: PaymentStatus.SUCCESS,
            paidAt: new Date(),
          },
        });

        const rental = await tx.rentalRequest.update({
          where: { id: rentalRequestId },
          data: { status: RentalRequestStatus.CONFIRMED },
          include: {
            property: { select: { id: true, title: true, landlordId: true } },
            tenant: { select: { name: true } },
          },
        });

        await tx.property.update({
          where: { id: rental.propertyId },
          data: { availabilityStatus: PropertyStatus.RENTED },
        });

        return rental;
      });

      await Promise.all([
        notificationService.notify({
          userId: rental.tenantId,
          type: NotificationType.PAYMENT_SUCCESS,
          title: "Payment successful",
          message: `Your payment for "${rental.property.title}" was received. Your rental is confirmed.`,
          data: { rentalRequestId, propertyId: rental.property.id },
        }),
        notificationService.notify({
          userId: rental.property.landlordId,
          type: NotificationType.PAYMENT_SUCCESS,
          title: "Rent payment received",
          message: `${rental.tenant.name} paid for "${rental.property.title}". The property is now marked as rented.`,
          data: { rentalRequestId, propertyId: rental.property.id },
        }),
      ]);

      console.log(`Payment ${existing.id} successful, rental ${rentalRequestId} confirmed.`);

      break;
    }

    default:
      console.log(`Unhandled event type ${event.type}.`);
  }
};
/**
 * Get all payments
 */
const getAllPayments = async () => {
  const result = await prisma.payment.findMany({
    include: {
      rentalRequest: {
        include: {
          tenant: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },

          property: {
            select: {
              id: true,
              title: true,
              rentPrice: true,
            },
          },
        },
      },
    },

    orderBy: {
      createdAt: "desc",
    },
  });

  return result;
};

export const paymentService = {
  createCheckout,
  handleWebhook,
  getAllPayments,
};
