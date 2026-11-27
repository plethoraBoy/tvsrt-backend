import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { resolveReceiptLabels } from "../src/nest/payments/receipt-labels";
import { renderReportFile } from "../src/nest/reports/exports";
import { ReportsService } from "../src/nest/reports/reports.service";
import type { BusinessSummaryReport } from "../src/nest/reports/reports.types";

const emptySummary = {
  generatedAt: "2026-01-01T00:00:00.000Z",
  period: { from: "2026-01-01", to: "2026-01-31", days: 31 },
  headline: {},
  comparison: {},
  cart: { itemsSold: 0, averageItemsPerOrder: 0, averageBasketValue: 0, topVariants: [], topAddons: [] },
  orders: { total: 0, pending: 0, completed: 0, cancelled: 0, conversionRate: 0, byStatus: {}, byType: {}, byHour: {} },
  sales: {
    total: 0,
    tax: 0,
    discount: 0,
    serviceCharge: 0,
    deliveryCharge: 0,
    refunds: 0,
    netSales: 0,
    paymentBreakdown: {},
    topItems: [],
    byDay: {},
  },
  staff: { headcount: 0, monthlyPayroll: 0, periodPayroll: 0, attendanceHours: 0, salesPerStaff: [] },
  procurement: {
    buyTotal: 0,
    sellTotal: 0,
    grossMargin: 0,
    purchaseOrders: 0,
    receivedOrders: 0,
    pendingOrders: 0,
    byDay: { buy: {}, sell: {} },
    topSuppliers: [],
    topIngredients: [],
  },
} as unknown as BusinessSummaryReport;

describe("localized receipt labels", () => {
  it("resolves English labels by default", () => {
    const labels = resolveReceiptLabels(undefined, "en-US");
    expect(labels.title).toBe("TAX INVOICE");
    expect(labels.subtotal).toBe("Subtotal");
    expect(labels.thankYou).toBe("Thank you for dining with us");
  });

  it("resolves Tamil labels from the query locale and Accept-Language", () => {
    expect(resolveReceiptLabels(undefined, undefined, "ta").title).toBe("வரி விலைப்பட்டியல்");
    expect(resolveReceiptLabels(undefined, "ta-IN").subtotal).toBe("இடைத்தொகை");
    expect(resolveReceiptLabels(undefined, "ta-IN", "en").thankYou).toBe("Thank you for dining with us");
  });

  it("applies explicit label overrides without changing business data keys", () => {
    const labels = resolveReceiptLabels(JSON.stringify({ title: "Custom", gstin: "VAT" }), undefined, "en");
    expect(labels.title).toBe("Custom");
    expect(labels.gstin).toBe("VAT");
    expect(labels.grandTotal).toBe("Grand total");
    expect(() => resolveReceiptLabels("not-json", undefined, "en")).toThrow(BadRequestException);
  });
});

describe("localized report exports", () => {
  function summaryRows(locale: "en" | "ta") {
    const service = Object.create(ReportsService.prototype) as ReportsService & {
      summaryRows: (report: BusinessSummaryReport, locale?: string) => unknown[][];
    };
    return service.summaryRows(emptySummary, locale);
  }

  it("renders English and Tamil summary headers and sections", () => {
    expect(summaryRows("en")[0]).toEqual(["Section", "Label", "Value"]);
    expect(summaryRows("en")[1][0]).toBe("Report");

    const tamil = summaryRows("ta");
    expect(tamil[0]).toEqual(["பிரிவு", "லேபிள்", "மதிப்பு"]);
    expect(tamil[1][0]).toBe("அறிக்கை");
    expect(tamil[2][0]).toBe("காலம்");
  });

  it("keeps export filenames, content types and UTF-8 data intact", async () => {
    const rows = summaryRows("ta");
    const csv = await renderReportFile("summary-report", "csv", rows, "ta");
    expect(csv.filename).toBe("summary-report.csv");
    expect(csv.contentType).toBe("text/csv; charset=utf-8");
    expect(String(csv.body)).toContain("பிரிவு");

    const pdf = await renderReportFile("sales-report", "pdf", [["தேதி", "ஆர்டர் எண்"]], "ta");
    expect(pdf.filename).toBe("sales-report.pdf");
    expect(pdf.contentType).toBe("application/pdf");
    expect(Buffer.isBuffer(pdf.body)).toBe(true);
  });
});
