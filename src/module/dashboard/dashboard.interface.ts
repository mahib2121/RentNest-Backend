export interface DashboardQuery {
  // Number of months to include in trend charts (default 6, max 24)
  months?: string;
}

export interface MonthlyPoint {
  month: string; // "YYYY-MM"
  total: number;
  count: number;
}

export type StatusCount<T extends string> = Record<T, number>;
