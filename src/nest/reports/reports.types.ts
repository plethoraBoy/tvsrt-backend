import type { ReorderAlert } from "../inventory/reorder-alerts";

export interface ReportTopItem {
  name: string;
  qty: number;
  revenue: number;
}

export interface SalesReport {
  totalSales: number;
  totalOrders: number;
  avgOrderValue: number;
  byDay: Record<string, number>;
  topItems: ReportTopItem[];
  paymentBreakdown: Record<string, number>;
}

export interface DashboardReport {
  totalSales: number;
  totalOrders: number;
  avgOrderValue: number;
  pending: number;
  completed: number;
  cancelled: number;
  lowStock: unknown[];
  bestSellers: Array<{ name: string; qty: number }>;
  recent: unknown[];
}

export interface PagedEnvelope<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface SummaryPeriod {
  from: string | null;
  to: string | null;
  days: number;
}

export interface SummaryMetricChange {
  current: number;
  previous: number;
  delta: number | null;
}

export interface BusinessSummaryHeadline {
  sales: number;
  orders: number;
  buy: number;
  sell: number;
  payroll: number;
  grossMargin: number;
}

export interface BusinessSummaryComparison {
  sales: SummaryMetricChange;
  orders: SummaryMetricChange;
  buy: SummaryMetricChange;
  payroll: SummaryMetricChange;
}

export interface SummaryRankedItem {
  name: string;
  qty: number;
  revenue: number;
}

export interface BusinessSummaryCart {
  itemsSold: number;
  averageItemsPerOrder: number;
  averageBasketValue: number;
  topVariants: SummaryRankedItem[];
  topAddons: SummaryRankedItem[];
}

export interface BusinessSummaryOrders {
  total: number;
  pending: number;
  completed: number;
  cancelled: number;
  conversionRate: number;
  byStatus: Record<string, number>;
  byType: Record<string, number>;
  byHour: Record<string, number>;
}

export interface BusinessSummarySales {
  total: number;
  tax: number;
  discount: number;
  serviceCharge: number;
  deliveryCharge: number;
  refunds: number;
  netSales: number;
  paymentBreakdown: Record<string, number>;
  topItems: SummaryRankedItem[];
  byDay: Record<string, number>;
}

export interface StaffSalesRow {
  userId: string;
  name: string;
  role: string;
  orders: number;
  sales: number;
  monthlySalary: number;
  periodSalary: number;
  attendanceHours: number;
}

export interface BusinessSummaryStaff {
  headcount: number;
  monthlyPayroll: number;
  periodPayroll: number;
  attendanceHours: number;
  salesPerStaff: StaffSalesRow[];
}

export interface SummarySupplier {
  name: string;
  orders: number;
  amount: number;
}

export interface SummaryIngredient {
  name: string;
  qty: number;
  cost: number;
}

export interface BusinessSummaryProcurement {
  buyTotal: number;
  sellTotal: number;
  grossMargin: number;
  purchaseOrders: number;
  receivedOrders: number;
  pendingOrders: number;
  byDay: { buy: Record<string, number>; sell: Record<string, number> };
  topSuppliers: SummarySupplier[];
  topIngredients: SummaryIngredient[];
}

export interface BusinessSummaryReport {
  generatedAt: string;
  period: SummaryPeriod;
  headline: BusinessSummaryHeadline;
  comparison: BusinessSummaryComparison;
  cart: BusinessSummaryCart;
  orders: BusinessSummaryOrders;
  sales: BusinessSummarySales;
  staff: BusinessSummaryStaff;
  procurement: BusinessSummaryProcurement;
}

export interface AnalyticsCustomerLifetimeValue {
  customerId: string;
  name: string;
  orders: number;
  spent: number;
  repeatRate: number;
  lastVisit: string;
}

export interface AnalyticsRetention {
  month: string;
  returning: number;
  total: number;
  rate: number;
}

export interface AnalyticsWastage {
  ingredientId: string;
  name: string;
  quantity: number;
  cost: number;
  reason: string | null;
  createdAt: string;
}

export interface AnalyticsReport {
  customerLifetimeValue: AnalyticsCustomerLifetimeValue[];
  retention: AnalyticsRetention[];
  reorder: ReorderAlert[];
  wastage: AnalyticsWastage[];
}
