import {
  PaymentStatus,
  PropertyStatus,
  RentalRequestStatus,
  Role,
  UserStatus,
} from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { DashboardQuery } from "./dashboard.interface";
import {
  growth,
  monthRanges,
  parseMonths,
  paymentTrend,
  percent,
  rentalRequestTrend,
  round,
  statusMap,
  toNumber,
  userSignupTrend,
} from "./dashboard.utils";

const PROPERTY_STATUSES = Object.values(PropertyStatus);
const REQUEST_STATUSES = Object.values(RentalRequestStatus);
const PAYMENT_STATUSES = Object.values(PaymentStatus);
const ROLES = Object.values(Role);
const USER_STATUSES = Object.values(UserStatus);

const tenantSelect = { id: true, name: true, email: true, profileImage: true };
const propertySelect = { id: true, title: true, city: true, rentPrice: true };

// Requests a landlord has accepted (APPROVED = awaiting payment, CONFIRMED = paid).
const ACCEPTED_STATUSES: RentalRequestStatus[] = [
  RentalRequestStatus.APPROVED,
  RentalRequestStatus.CONFIRMED,
];
// A rental counts as paid once its payment succeeded (older rows may still be APPROVED).
const PAID = { payment: { status: PaymentStatus.SUCCESS } };
const UNPAID_APPROVED = {
  status: RentalRequestStatus.APPROVED,
  OR: [
    { payment: null },
    { payment: { status: { not: PaymentStatus.SUCCESS } } },
  ],
};

// Requests the landlord has actually decided on.
const DECIDED_STATUSES: RentalRequestStatus[] = [
  RentalRequestStatus.APPROVED,
  RentalRequestStatus.CONFIRMED,
  RentalRequestStatus.REJECTED,
];

const ratingDistribution = (
  rows: { rating: number; _count: { _all: number } }[],
) => {
  const dist: Record<string, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of rows) dist[r.rating] = r._count._all;
  return dist;
};

const leaseEnd = (moveInDate: Date, durationMonths: number) => {
  const end = new Date(moveInDate);
  end.setUTCMonth(end.getUTCMonth() + durationMonths);
  return end;
};

/* ------------------------------------------------------------------ */
/*  ADMIN — platform-wide health                                       */
/* ------------------------------------------------------------------ */
const getAdminDashboard = async (query: DashboardQuery) => {
  const months = parseMonths(query.months);
  const { startOfThisMonth, startOfLastMonth } = monthRanges();
  const successThisMonth = {
    status: PaymentStatus.SUCCESS,
    paidAt: { gte: startOfThisMonth },
  };
  const successLastMonth = {
    status: PaymentStatus.SUCCESS,
    paidAt: { gte: startOfLastMonth, lt: startOfThisMonth },
  };

  const [
    usersByRole,
    usersByStatus,
    newUsersThisMonth,
    newUsersLastMonth,
    propertiesByStatus,
    propertyRent,
    propertiesByCategory,
    categories,
    propertiesByCity,
    requestsByStatus,
    requestsThisMonth,
    requestsLastMonth,
    paymentsByStatus,
    revenueThisMonth,
    revenueLastMonth,
    reviewStats,
    reviewDist,
    revenueTrend,
    requestTrend,
    signupTrend,
    recentPayments,
    recentRequests,
  ] = await Promise.all([
    prisma.user.groupBy({ by: ["role"], _count: { _all: true } }),
    prisma.user.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.user.count({ where: { createdAt: { gte: startOfThisMonth } } }),
    prisma.user.count({
      where: { createdAt: { gte: startOfLastMonth, lt: startOfThisMonth } },
    }),
    prisma.property.groupBy({
      by: ["availabilityStatus"],
      _count: { _all: true },
    }),
    prisma.property.aggregate({
      _avg: { rentPrice: true },
      _min: { rentPrice: true },
      _max: { rentPrice: true },
    }),
    prisma.property.groupBy({
      by: ["categoryId"],
      _count: { _all: true },
      orderBy: { _count: { categoryId: "desc" } },
    }),
    prisma.category.findMany({ select: { id: true, name: true } }),
    prisma.property.groupBy({
      by: ["city"],
      _count: { _all: true },
      orderBy: { _count: { city: "desc" } },
      take: 5,
    }),
    prisma.rentalRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.rentalRequest.count({
      where: { createdAt: { gte: startOfThisMonth } },
    }),
    prisma.rentalRequest.count({
      where: { createdAt: { gte: startOfLastMonth, lt: startOfThisMonth } },
    }),
    prisma.payment.groupBy({
      by: ["status"],
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.payment.aggregate({
      where: successThisMonth,
      _sum: { amount: true },
    }),
    prisma.payment.aggregate({
      where: successLastMonth,
      _sum: { amount: true },
    }),
    prisma.review.aggregate({ _count: { _all: true }, _avg: { rating: true } }),
    prisma.review.groupBy({ by: ["rating"], _count: { _all: true } }),
    paymentTrend(months),
    rentalRequestTrend(months),
    userSignupTrend(months),
    prisma.payment.findMany({
      where: { status: PaymentStatus.SUCCESS },
      orderBy: { paidAt: "desc" },
      take: 5,
      include: {
        rentalRequest: {
          select: {
            id: true,
            tenant: { select: tenantSelect },
            property: { select: propertySelect },
          },
        },
      },
    }),
    prisma.rentalRequest.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      include: {
        tenant: { select: tenantSelect },
        property: { select: propertySelect },
      },
    }),
  ]);

  // Users
  const byRole = statusMap(ROLES, usersByRole, "role");
  const byUserStatus = statusMap(USER_STATUSES, usersByStatus, "status");
  const totalUsers = Object.values(byRole).reduce((a, b) => a + b, 0);

  // Properties
  const byPropertyStatus = statusMap(
    PROPERTY_STATUSES,
    propertiesByStatus,
    "availabilityStatus",
  );
  const totalProperties = Object.values(byPropertyStatus).reduce(
    (a, b) => a + b,
    0,
  );
  const listedProperties = totalProperties - byPropertyStatus.INACTIVE;
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));

  // Rental requests
  const byRequestStatus = statusMap(
    REQUEST_STATUSES,
    requestsByStatus,
    "status",
  );
  const totalRequests = Object.values(byRequestStatus).reduce(
    (a, b) => a + b,
    0,
  );
  const accepted = ACCEPTED_STATUSES.reduce(
    (s, k) => s + byRequestStatus[k],
    0,
  );
  const decided = DECIDED_STATUSES.reduce((s, k) => s + byRequestStatus[k], 0);

  // Payments
  const paymentCount = statusMap(PAYMENT_STATUSES, paymentsByStatus, "status");
  const paymentAmount = Object.fromEntries(
    PAYMENT_STATUSES.map((s) => [
      s,
      round(
        toNumber(paymentsByStatus.find((p) => p.status === s)?._sum.amount),
      ),
    ]),
  ) as Record<PaymentStatus, number>;
  const thisMonthRevenue = toNumber(revenueThisMonth._sum.amount);
  const lastMonthRevenue = toNumber(revenueLastMonth._sum.amount);

  return {
    users: {
      total: totalUsers,
      byRole,
      byStatus: byUserStatus,
      newThisMonth: newUsersThisMonth,
      newLastMonth: newUsersLastMonth,
      growthPercent: growth(newUsersThisMonth, newUsersLastMonth),
    },
    properties: {
      total: totalProperties,
      byStatus: byPropertyStatus,
      occupancyRate: percent(byPropertyStatus.RENTED, listedProperties),
      rent: {
        average: round(toNumber(propertyRent._avg.rentPrice)),
        min: toNumber(propertyRent._min.rentPrice),
        max: toNumber(propertyRent._max.rentPrice),
      },
      byCategory: propertiesByCategory.map((c) => ({
        categoryId: c.categoryId,
        name: categoryName.get(c.categoryId) ?? "Unknown",
        count: c._count._all,
      })),
      topCities: propertiesByCity.map((c) => ({
        city: c.city,
        count: c._count._all,
      })),
    },
    rentalRequests: {
      total: totalRequests,
      byStatus: byRequestStatus,
      acceptanceRate: percent(accepted, decided),
      conversionRate: percent(byRequestStatus.CONFIRMED, totalRequests),
      thisMonth: requestsThisMonth,
      lastMonth: requestsLastMonth,
      growthPercent: growth(requestsThisMonth, requestsLastMonth),
    },
    financial: {
      totalRevenue: paymentAmount.SUCCESS,
      pendingAmount: paymentAmount.PENDING,
      refundedAmount: paymentAmount.REFUNDED,
      failedAmount: paymentAmount.FAILED,
      revenueThisMonth: round(thisMonthRevenue),
      revenueLastMonth: round(lastMonthRevenue),
      growthPercent: growth(thisMonthRevenue, lastMonthRevenue),
      averageTransaction: round(
        paymentCount.SUCCESS === 0
          ? 0
          : paymentAmount.SUCCESS / paymentCount.SUCCESS,
      ),
      paymentsByStatus: paymentCount,
      paymentSuccessRate: percent(
        paymentCount.SUCCESS,
        paymentCount.SUCCESS + paymentCount.FAILED,
      ),
    },
    reviews: {
      total: reviewStats._count._all,
      averageRating: round(toNumber(reviewStats._avg.rating), 1),
      distribution: ratingDistribution(reviewDist),
    },
    trends: {
      months,
      revenue: revenueTrend,
      rentalRequests: requestTrend,
      userSignups: signupTrend,
    },
    recent: {
      payments: recentPayments,
      rentalRequests: recentRequests,
    },
  };
};

/* ------------------------------------------------------------------ */
/*  LANDLORD — own properties, incoming requests, earnings             */
/* ------------------------------------------------------------------ */
const getLandlordDashboard = async (
  landlordId: string,
  query: DashboardQuery,
) => {
  const months = parseMonths(query.months);
  const { now, startOfThisMonth, startOfLastMonth } = monthRanges();
  const ownRequest = { property: { landlordId } };
  const ownPayment = { rentalRequest: ownRequest };

  const [
    propertiesByStatus,
    propertyRent,
    requestsByStatus,
    requestsThisMonth,
    awaitingPaymentCount,
    paymentsByStatus,
    earningsThisMonth,
    earningsLastMonth,
    reviewStats,
    reviewDist,
    activeLeases,
    earningsTrend,
    requestTrend,
    topProperties,
    pendingRequests,
    recentPayments,
  ] = await Promise.all([
    prisma.property.groupBy({
      by: ["availabilityStatus"],
      where: { landlordId },
      _count: { _all: true },
    }),
    prisma.property.aggregate({
      where: { landlordId },
      _avg: { rentPrice: true },
      _sum: { rentPrice: true },
    }),
    prisma.rentalRequest.groupBy({
      by: ["status"],
      where: ownRequest,
      _count: { _all: true },
    }),
    prisma.rentalRequest.count({
      where: { ...ownRequest, createdAt: { gte: startOfThisMonth } },
    }),
    prisma.rentalRequest.count({
      where: { ...ownRequest, ...UNPAID_APPROVED },
    }),
    prisma.payment.groupBy({
      by: ["status"],
      where: ownPayment,
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.payment.aggregate({
      where: {
        ...ownPayment,
        status: PaymentStatus.SUCCESS,
        paidAt: { gte: startOfThisMonth },
      },
      _sum: { amount: true },
    }),
    prisma.payment.aggregate({
      where: {
        ...ownPayment,
        status: PaymentStatus.SUCCESS,
        paidAt: { gte: startOfLastMonth, lt: startOfThisMonth },
      },
      _sum: { amount: true },
    }),
    prisma.review.aggregate({
      where: { property: { landlordId } },
      _count: { _all: true },
      _avg: { rating: true },
    }),
    prisma.review.groupBy({
      by: ["rating"],
      where: { property: { landlordId } },
      _count: { _all: true },
    }),
    prisma.rentalRequest.findMany({
      where: {
        ...ownRequest,
        ...PAID,
        moveInDate: { lte: now },
      },
      select: { moveInDate: true, durationMonths: true },
    }),
    paymentTrend(months, { landlordId }),
    rentalRequestTrend(months, { landlordId }),
    prisma.property.findMany({
      where: { landlordId },
      orderBy: { rentalRequests: { _count: "desc" } },
      take: 5,
      select: {
        ...propertySelect,
        availabilityStatus: true,
        _count: { select: { rentalRequests: true, reviews: true } },
      },
    }),
    prisma.rentalRequest.findMany({
      where: { ...ownRequest, status: RentalRequestStatus.PENDING },
      orderBy: { createdAt: "asc" },
      take: 5,
      include: {
        tenant: { select: tenantSelect },
        property: { select: propertySelect },
      },
    }),
    prisma.payment.findMany({
      where: { ...ownPayment, status: PaymentStatus.SUCCESS },
      orderBy: { paidAt: "desc" },
      take: 5,
      include: {
        rentalRequest: {
          select: {
            id: true,
            tenant: { select: tenantSelect },
            property: { select: propertySelect },
          },
        },
      },
    }),
  ]);

  // Properties
  const byPropertyStatus = statusMap(
    PROPERTY_STATUSES,
    propertiesByStatus,
    "availabilityStatus",
  );
  const totalProperties = Object.values(byPropertyStatus).reduce(
    (a, b) => a + b,
    0,
  );
  const listed = totalProperties - byPropertyStatus.INACTIVE;

  // Requests
  const byRequestStatus = statusMap(
    REQUEST_STATUSES,
    requestsByStatus,
    "status",
  );
  const totalRequests = Object.values(byRequestStatus).reduce(
    (a, b) => a + b,
    0,
  );
  const accepted = ACCEPTED_STATUSES.reduce(
    (s, k) => s + byRequestStatus[k],
    0,
  );
  const decided = DECIDED_STATUSES.reduce((s, k) => s + byRequestStatus[k], 0);

  // Payments
  const paymentCount = statusMap(PAYMENT_STATUSES, paymentsByStatus, "status");
  const sumFor = (s: PaymentStatus) =>
    round(toNumber(paymentsByStatus.find((p) => p.status === s)?._sum.amount));
  const totalEarnings = sumFor(PaymentStatus.SUCCESS);
  const thisMonth = toNumber(earningsThisMonth._sum.amount);
  const lastMonth = toNumber(earningsLastMonth._sum.amount);

  const activeTenants = activeLeases.filter(
    (l) => leaseEnd(l.moveInDate, l.durationMonths) > now,
  ).length;

  return {
    properties: {
      total: totalProperties,
      byStatus: byPropertyStatus,
      occupancyRate: percent(byPropertyStatus.RENTED, listed),
      averageRent: round(toNumber(propertyRent._avg.rentPrice)),
      // Monthly rent if every listed property were rented
      potentialMonthlyIncome: round(toNumber(propertyRent._sum.rentPrice)),
      topProperties: topProperties.map(({ _count, ...p }) => ({
        ...p,
        rentPrice: toNumber(p.rentPrice),
        totalRequests: _count.rentalRequests,
        totalReviews: _count.reviews,
      })),
    },
    rentalRequests: {
      total: totalRequests,
      byStatus: byRequestStatus,
      awaitingAction: byRequestStatus.PENDING,
      awaitingPayment: awaitingPaymentCount,
      acceptanceRate: percent(accepted, decided),
      thisMonth: requestsThisMonth,
      activeTenants,
    },
    financial: {
      totalEarnings,
      earningsThisMonth: round(thisMonth),
      earningsLastMonth: round(lastMonth),
      growthPercent: growth(thisMonth, lastMonth),
      pendingAmount: sumFor(PaymentStatus.PENDING),
      refundedAmount: sumFor(PaymentStatus.REFUNDED),
      averagePayment: round(
        paymentCount.SUCCESS === 0 ? 0 : totalEarnings / paymentCount.SUCCESS,
      ),
      paymentsByStatus: paymentCount,
    },
    reviews: {
      total: reviewStats._count._all,
      averageRating: round(toNumber(reviewStats._avg.rating), 1),
      distribution: ratingDistribution(reviewDist),
    },
    trends: {
      months,
      earnings: earningsTrend,
      rentalRequests: requestTrend,
    },
    recent: {
      pendingRequests,
      payments: recentPayments,
    },
  };
};

/* ------------------------------------------------------------------ */
/*  TENANT — own requests, rentals, spending                           */
/* ------------------------------------------------------------------ */
const getTenantDashboard = async (tenantId: string, query: DashboardQuery) => {
  const months = parseMonths(query.months);
  const { now, startOfThisMonth } = monthRanges();

  const [
    requestsByStatus,
    paymentsByStatus,
    spentThisMonth,
    lastPayment,
    confirmedRentals,
    awaitingPayment,
    reviewsGiven,
    reviewable,
    spendingTrend,
    recentRequests,
  ] = await Promise.all([
    prisma.rentalRequest.groupBy({
      by: ["status"],
      where: { tenantId },
      _count: { _all: true },
    }),
    prisma.payment.groupBy({
      by: ["status"],
      where: { rentalRequest: { tenantId } },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.payment.aggregate({
      where: {
        rentalRequest: { tenantId },
        status: PaymentStatus.SUCCESS,
        paidAt: { gte: startOfThisMonth },
      },
      _sum: { amount: true },
    }),
    prisma.payment.findFirst({
      where: { rentalRequest: { tenantId }, status: PaymentStatus.SUCCESS },
      orderBy: { paidAt: "desc" },
      select: {
        id: true,
        amount: true,
        paidAt: true,
        method: true,
        rentalRequest: { select: { property: { select: propertySelect } } },
      },
    }),
    prisma.rentalRequest.findMany({
      where: { tenantId, ...PAID },
      orderBy: { moveInDate: "asc" },
      include: { property: { select: propertySelect } },
    }),
    // Approved by landlord but not yet paid
    prisma.rentalRequest.findMany({
      where: { tenantId, ...UNPAID_APPROVED },
      include: { property: { select: propertySelect } },
    }),
    prisma.review.aggregate({
      where: { tenantId },
      _count: { _all: true },
      _avg: { rating: true },
    }),
    // Paid rentals the tenant hasn't reviewed yet
    prisma.rentalRequest.findMany({
      where: { tenantId, ...PAID, review: null },
      select: { id: true, property: { select: propertySelect } },
    }),
    paymentTrend(months, { tenantId }),
    prisma.rentalRequest.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: {
        property: { select: propertySelect },
        payment: { select: { status: true, amount: true, paidAt: true } },
      },
    }),
  ]);

  const byRequestStatus = statusMap(
    REQUEST_STATUSES,
    requestsByStatus,
    "status",
  );
  const totalRequests = Object.values(byRequestStatus).reduce(
    (a, b) => a + b,
    0,
  );

  const paymentCount = statusMap(PAYMENT_STATUSES, paymentsByStatus, "status");
  const sumFor = (s: PaymentStatus) =>
    round(toNumber(paymentsByStatus.find((p) => p.status === s)?._sum.amount));

  const withLease = confirmedRentals.map((r) => ({
    ...r,
    leaseEndDate: leaseEnd(r.moveInDate, r.durationMonths),
  }));
  const activeRentals = withLease.filter(
    (r) => r.moveInDate <= now && r.leaseEndDate > now,
  );
  const upcomingMoveIns = withLease.filter((r) => r.moveInDate > now);
  const completedRentals = withLease.filter((r) => r.leaseEndDate <= now);

  const amountDue = awaitingPayment.reduce(
    (s, r) => s + toNumber(r.property.rentPrice),
    0,
  );

  return {
    rentalRequests: {
      total: totalRequests,
      byStatus: byRequestStatus,
      successRate: percent(
        byRequestStatus.APPROVED + byRequestStatus.CONFIRMED,
        totalRequests - byRequestStatus.CANCELLED,
      ),
    },
    rentals: {
      active: activeRentals.length,
      upcoming: upcomingMoveIns.length,
      completed: completedRentals.length,
      activeRentals,
      upcomingMoveIns,
    },
    financial: {
      totalSpent: sumFor(PaymentStatus.SUCCESS),
      spentThisMonth: round(toNumber(spentThisMonth._sum.amount)),
      refundedAmount: sumFor(PaymentStatus.REFUNDED),
      amountDue: round(amountDue),
      awaitingPayment,
      paymentsByStatus: paymentCount,
      lastPayment,
    },
    reviews: {
      given: reviewsGiven._count._all,
      averageRatingGiven: round(toNumber(reviewsGiven._avg.rating), 1),
      pending: reviewable.length,
      pendingReviews: reviewable,
    },
    trends: {
      months,
      spending: spendingTrend,
    },
    recent: {
      rentalRequests: recentRequests,
    },
  };
};

export const DashboardService = {
  getAdminDashboard,
  getLandlordDashboard,
  getTenantDashboard,
};
