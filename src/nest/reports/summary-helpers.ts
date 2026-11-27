import { D, round2, type Numeric } from "../common/money";
import type { ReportFilters } from "./filters";
import type { SummaryMetricChange } from "./reports.types";

export interface ShiftedPeriod {
  from: Date | null;
  to: Date | null;
  days: number;
  monthDays: number;
  previousFrom: Date | null;
  previousTo: Date | null;
}

const pad = (value: number): string => String(value).padStart(2, "0");

/** Calendar date key in local time, matching the YYYY-MM-DD report query format. */
export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Calendar date key in UTC, matching the existing report `byDay` buckets. */
export function utcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Inclusive number of calendar days between two local dates (0 without a range). */
export function inclusiveDayCount(from?: Date, to?: Date): number {
  if (!from || !to) return 0;
  const start = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const end = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  if (end < start) return 0;
  return Math.round((end - start) / 86400000) + 1;
}

export function daysInMonth(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}

/** Subtract calendar days (not milliseconds) so DST changes cannot shift a date. */
function subtractDays(date: Date, days: number): Date {
  const shifted = new Date(date.getTime());
  shifted.setDate(shifted.getDate() - days);
  return shifted;
}

/**
 * Derives the selected period and the immediately preceding period of the same
 * inclusive length. Report query dates are local midnight/end-of-day values.
 */
export function shiftPeriod(filters: Pick<ReportFilters, "from" | "to">): ShiftedPeriod {
  const from = filters.from ?? null;
  const to = filters.to ?? null;
  const days = inclusiveDayCount(from ?? undefined, to ?? undefined);
  const anchor = from ?? to ?? new Date();
  return {
    from,
    to,
    days,
    monthDays: daysInMonth(anchor),
    previousFrom: from ? subtractDays(from, days) : null,
    previousTo: to ? subtractDays(to, days) : null,
  };
}

/** HALF_UP monetary rounding shared by every summary section. */
export function money(value: Numeric): number {
  return round2(D(value)).toNumber();
}

/** Percentage change; null when a non-zero change starts from zero. */
export function percentageDelta(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return money(D(current).minus(previous).dividedBy(Math.abs(previous)).times(100));
}

export function metricChange(current: number, previous: number): SummaryMetricChange {
  return { current, previous, delta: percentageDelta(current, previous) };
}

/** Pro-rata monthly salary for the selected inclusive days. */
export function proratedSalary(monthlySalary: Numeric, periodDays: number, monthDays: number): number {
  if (periodDays <= 0 || monthDays <= 0) return 0;
  return money(D(monthlySalary).times(periodDays).dividedBy(monthDays));
}

/** Closed, forward-moving attendance intervals only; open/invalid ones are skipped. */
export function attendanceHoursBetween(clockIn: Date, clockOut: Date | null): number | null {
  if (!clockOut) return null;
  const milliseconds = clockOut.getTime() - clockIn.getTime();
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return null;
  return milliseconds / 3600000;
}
