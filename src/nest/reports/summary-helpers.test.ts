import { describe, expect, it } from "vitest";
import {
  attendanceHoursBetween,
  daysInMonth,
  inclusiveDayCount,
  localDateKey,
  metricChange,
  money,
  percentageDelta,
  proratedSalary,
  shiftPeriod,
  utcDateKey,
} from "./summary-helpers";

describe("business summary helpers", () => {
  it("rounds monetary values with HALF_UP", () => {
    expect(money("1.005")).toBe(1.01);
    expect(money("2.344")).toBe(2.34);
    expect(money(0)).toBe(0);
  });

  it("computes percentage deltas with the zero-baseline rules", () => {
    expect(percentageDelta(120, 100)).toBe(20);
    expect(percentageDelta(80, 100)).toBe(-20);
    expect(percentageDelta(0, 0)).toBe(0);
    expect(percentageDelta(10, 0)).toBeNull();
    expect(metricChange(100, 0)).toEqual({ current: 100, previous: 0, delta: null });
  });

  it("prorates monthly salary by inclusive days", () => {
    expect(proratedSalary(30000, 15, 30)).toBe(15000);
    expect(proratedSalary(30000, 0, 31)).toBe(0);
    expect(proratedSalary("33333.33", 1, 3)).toBe(11111.11);
  });

  it("shifts a period by its inclusive day count", () => {
    const from = new Date(2026, 0, 1);
    const to = new Date(2026, 0, 31, 23, 59, 59, 999);
    const period = shiftPeriod({ from, to });

    expect(period.days).toBe(31);
    expect(period.monthDays).toBe(31);
    expect(period.previousFrom && localDateKey(period.previousFrom)).toBe("2025-12-01");
    expect(period.previousTo && localDateKey(period.previousTo)).toBe("2025-12-31");
    expect(inclusiveDayCount(from, to)).toBe(31);
    expect(inclusiveDayCount()).toBe(0);
    expect(daysInMonth(new Date(2024, 1, 10))).toBe(29);
    expect(utcDateKey(new Date("2026-01-02T03:04:05.000Z"))).toBe("2026-01-02");
  });

  it("skips open and invalid attendance intervals", () => {
    const start = new Date("2026-01-02T09:00:00.000Z");
    expect(attendanceHoursBetween(start, null)).toBeNull();
    expect(attendanceHoursBetween(start, start)).toBeNull();
    expect(attendanceHoursBetween(start, new Date("2026-01-02T08:00:00.000Z"))).toBeNull();
    expect(attendanceHoursBetween(start, new Date("2026-01-02T17:30:00.000Z"))).toBe(8.5);
  });
});
