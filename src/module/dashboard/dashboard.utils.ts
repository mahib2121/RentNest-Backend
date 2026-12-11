import { Prisma } from "../../../generated/prisma/client";
import { prisma } from "../../lib/prisma";
import { MonthlyPoint } from "./dashboard.interface";

export const toNumber = (value: unknown): number =>
  value === null || value === undefined ? 0 : Number(value);

export const round = (value: number, digits = 2): number =>
  Number(value.toFixed(digits));

export const percent = (part: number, whole: number): number =>
  whole === 0 ? 0 : round((part / whole) * 100);

// Growth of `current` relative to `previous`, in percent.
export const growth = (current: number, previous: number): number => {
  if (previous === 0) return current === 0 ? 0 : 100;
  return round(((current - previous) / previous) * 100);
};

export const parseMonths = (raw: unknown): number => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) return 6;
  return Math.min(n, 24);
};

// Turn a Prisma groupBy result into { STATUS: count } with every enum value present.
export const statusMap = <T extends string>(
  values: readonly T[],
  rows: { _count: { _all: number } }[],
  key: string,
): Record<T, number> => {
  const result = Object.fromEntries(values.map((v) => [v, 0])) as Record<
    T,
    number
  >;
  for (const row of rows) {
    const status = (row as unknown as Record<string, T>)[key];
    if (status !== undefined) result[status] = row._count._all;
  }
  return result;
};

export const monthRanges = () => {
  const now = new Date();
  const startOfThisMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  const startOfLastMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1),
  );
  return { now, startOfThisMonth, startOfLastMonth };
};

const trendStart = (months: number) => {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1),
  );
};

// Fill missing months with zeros so charts always get a continuous series.
const fillMonths = (
  months: number,
  rows: { month: string; total: number | null; count: number }[],
): MonthlyPoint[] => {
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  const start = trendStart(months);
  const series: MonthlyPoint[] = [];

  for (let i = 0; i < months; i++) {
    const d = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1),
    );
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const row = byMonth.get(key);
    series.push({
      month: key,
      total: round(toNumber(row?.total)),
      count: toNumber(row?.count),
    });
  }
  return series;
};

type TrendScope = { landlordId?: string; tenantId?: string };

const scopeFilter = ({ landlordId, tenantId }: TrendScope) =>
  Prisma.sql`${landlordId ? Prisma.sql`AND pr.landlord_id = ${landlordId}` : Prisma.empty}
             ${tenantId ? Prisma.sql`AND r.tenant_id = ${tenantId}` : Prisma.empty}`;

// Successful payment volume per month (revenue / earnings / spending depending on scope).
export const paymentTrend = async (months: number, scope: TrendScope = {}) => {
  const rows = await prisma.$queryRaw<
    { month: string; total: number | null; count: number }[]
  >`
    SELECT to_char(date_trunc('month', p.paid_at), 'YYYY-MM') AS month,
           SUM(p.amount)::float AS total,
           COUNT(*)::int AS count
    FROM payments p
    JOIN rental_requests r ON r.id = p.rental_request_id
    JOIN properties pr ON pr.id = r.property_id
    WHERE p.status = 'SUCCESS'
      AND p.paid_at >= ${trendStart(months)}
      ${scopeFilter(scope)}
    GROUP BY 1
  `;
  return fillMonths(months, rows);
};

// Rental requests created per month.
export const rentalRequestTrend = async (
  months: number,
  scope: TrendScope = {},
) => {
  const rows = await prisma.$queryRaw<
    { month: string; total: number | null; count: number }[]
  >`
    SELECT to_char(date_trunc('month', r.created_at), 'YYYY-MM') AS month,
           COUNT(*)::int AS total,
           COUNT(*)::int AS count
    FROM rental_requests r
    JOIN properties pr ON pr.id = r.property_id
    WHERE r.created_at >= ${trendStart(months)}
      ${scopeFilter(scope)}
    GROUP BY 1
  `;
  return fillMonths(months, rows).map(({ month, count }) => ({ month, count }));
};

// New user registrations per month (admin only).
export const userSignupTrend = async (months: number) => {
  const rows = await prisma.$queryRaw<
    { month: string; total: number | null; count: number }[]
  >`
    SELECT to_char(date_trunc('month', u.created_at), 'YYYY-MM') AS month,
           COUNT(*)::int AS total,
           COUNT(*)::int AS count
    FROM users u
    WHERE u.created_at >= ${trendStart(months)}
    GROUP BY 1
  `;
  return fillMonths(months, rows).map(({ month, count }) => ({ month, count }));
};
