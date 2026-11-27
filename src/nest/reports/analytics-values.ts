import { D, str, type Numeric } from "../common/money";
import type {
  AnalyticsCustomerLifetimeValue,
  AnalyticsRetention,
  AnalyticsWastage,
} from "./reports.types";

interface AnalyticsOrder {
  customerId: string | null;
  createdAt: Date;
  customer?: { name: string } | null;
  payments: Array<{ amount: Numeric; status: string }>;
}

function rate(numerator: number, denominator: number): number {
  if (!denominator) return 0;
  return D(numerator).dividedBy(D(denominator)).toDecimalPlaces(4).toNumber();
}

export function customerLifetimeValue(orders: AnalyticsOrder[]): AnalyticsCustomerLifetimeValue[] {
  const byCustomer = new Map<
    string,
    { name: string; orders: number; spent: ReturnType<typeof D>; lastVisit: Date }
  >();

  for (const order of orders) {
    if (!order.customerId) continue;
    const entry = byCustomer.get(order.customerId) ?? {
      name: order.customer?.name ?? order.customerId,
      orders: 0,
      spent: D(0),
      lastVisit: order.createdAt,
    };
    entry.orders += 1;
    for (const payment of order.payments) {
      if (payment.status === "SUCCESS") entry.spent = entry.spent.plus(D(payment.amount));
    }
    if (order.createdAt.getTime() > entry.lastVisit.getTime()) entry.lastVisit = order.createdAt;
    byCustomer.set(order.customerId, entry);
  }

  return [...byCustomer.entries()]
    .map(([customerId, entry]) => ({
      customerId,
      name: entry.name,
      orders: entry.orders,
      spent: Number(str(entry.spent)),
      repeatRate: rate(entry.orders - 1, entry.orders),
      lastVisit: entry.lastVisit.toISOString(),
    }))
    .sort((a, b) => b.spent - a.spent || a.customerId.localeCompare(b.customerId));
}

/** A visit is "returning" when that customer placed an earlier order in a prior month. */
export function retentionByMonth(orders: AnalyticsOrder[]): AnalyticsRetention[] {
  const firstOrder = new Map<string, number>();
  for (const order of orders) {
    if (!order.customerId) continue;
    const time = order.createdAt.getTime();
    const previous = firstOrder.get(order.customerId);
    if (previous === undefined || time < previous) firstOrder.set(order.customerId, time);
  }

  const months = new Map<string, { returning: number; total: number }>();
  for (const order of orders) {
    const month = order.createdAt.toISOString().slice(0, 7);
    const entry = months.get(month) ?? { returning: 0, total: 0 };
    entry.total += 1;
    const monthStart = new Date(`${month}-01T00:00:00.000Z`).getTime();
    if (order.customerId && (firstOrder.get(order.customerId) ?? Infinity) < monthStart) {
      entry.returning += 1;
    }
    months.set(month, entry);
  }

  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, entry]) => ({
      month,
      returning: entry.returning,
      total: entry.total,
      rate: rate(entry.returning, entry.total),
    }));
}

export interface WastageSource {
  ingredientId: string;
  quantity: Numeric;
  unitCost: Numeric;
  reason: string | null;
  createdAt: Date;
  ingredient: { name: string } | null | undefined;
}

export function wastageAnalytics(records: WastageSource[]): AnalyticsWastage[] {
  return records.map((record) => ({
    ingredientId: record.ingredientId,
    name: record.ingredient?.name ?? record.ingredientId,
    quantity: D(record.quantity).toNumber(),
    cost: Number(str(D(record.quantity).times(D(record.unitCost)))),
    reason: record.reason,
    createdAt: record.createdAt.toISOString(),
  }));
}
