import "reflect-metadata";
import type { Response } from "express";
import { describe, expect, it } from "vitest";
import { PERMISSIONS_KEY } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { PrismaService } from "../prisma/prisma.service";
import {
  isReportFile,
  renderReportFile,
  REPORT_EXPORT_CONTENT_TYPES,
  type ReportFile,
} from "./exports";
import { isReportExportFormat, parseReportFilters } from "./filters";
import { ReportsController } from "./reports.controller";
import { ReportsService } from "./reports.service";
import { buildXlsx } from "./xlsx";

function bodyBuffer(file: ReportFile): Buffer {
  return Buffer.isBuffer(file.body) ? file.body : Buffer.from(file.body, "utf8");
}

describe("report export formats", () => {
  it("parses csv, xlsx and pdf formats and rejects unknown values", () => {
    expect(parseReportFilters({ format: "xlsx" }).format).toBe("xlsx");
    expect(parseReportFilters({ format: "pdf" }).format).toBe("pdf");
    expect(parseReportFilters({}, { defaultFormat: "csv" }).format).toBe("csv");
    expect(isReportExportFormat("xlsx")).toBe(true);
    expect(isReportExportFormat("json")).toBe(false);
    expect(() => parseReportFilters({ format: "doc" })).toThrow("report.invalidFormat");
  });

  it("builds an XLSX package containing raw UTF-8 Tamil text", () => {
    const workbook = buildXlsx([
      ["Ingredient", "Revenue"],
      ["தோசை", "12.50"],
    ]);
    expect(workbook.subarray(0, 2).toString("ascii")).toBe("PK");
    expect(workbook.includes(Buffer.from("தோசை", "utf8"))).toBe(true);
    expect(workbook.includes(Buffer.from("[Content_Types].xml", "utf8"))).toBe(true);
    expect(workbook.includes(Buffer.from("xl/worksheets/sheet1.xml", "utf8"))).toBe(true);
  });

  it("uses format-specific content types and filenames", async () => {
    const rows = [
      ["Header"],
      ["இட்லி"],
    ] as const;
    const csv = await renderReportFile("sales-report", "csv", rows);
    const xlsx = await renderReportFile("sales-report", "xlsx", rows);
    const pdf = await renderReportFile("sales-report", "pdf", rows);

    expect(csv.filename).toBe("sales-report.csv");
    expect(csv.contentType).toBe(REPORT_EXPORT_CONTENT_TYPES.csv);
    expect(bodyBuffer(csv).toString("utf8").charCodeAt(0)).toBe(0xfeff);
    expect(xlsx.filename).toBe("sales-report.xlsx");
    expect(xlsx.contentType).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(pdf.filename).toBe("sales-report.pdf");
    expect(pdf.contentType).toBe("application/pdf");
    expect(bodyBuffer(pdf).subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(bodyBuffer(pdf).includes(Buffer.from("sales-report.csv", "utf8"))).toBe(true);
  });

  it("rejects json on dedicated export endpoints", async () => {
    const service = new ReportsService({} as PrismaService);
    await expect(service.salesExportFile({ format: "json" })).rejects.toThrow("report.invalidExportFormat");
  });

  it("exports filtered inventory rows as XLSX with Tamil text intact", async () => {
    const prisma = {
      inventory: {
        findMany: async () => [
          {
            updatedAt: new Date("2026-11-21T10:00:00.000Z"),
            branch: { name: "Main" },
            ingredient: {
              name: "Dosa batter",
              nameTa: "தோசை மாவு",
              unit: "kg",
              minStock: "2",
              costPerUnit: "35.50",
            },
            quantity: "5",
          },
        ],
      },
    };
    const service = new ReportsService(prisma as unknown as PrismaService);
    const result = await service.inventory({ format: "xlsx" });
    expect(isReportFile(result)).toBe(true);
    if (!isReportFile(result)) throw new Error("Expected a report file");
    expect(result.filename).toBe("inventory-report.xlsx");
    expect(bodyBuffer(result).includes(Buffer.from("தோசை மாவு", "utf8"))).toBe(true);
  });

  it("sends export files with attachment headers", async () => {
    const file: ReportFile = {
      filename: "sales-report.xlsx",
      contentType: REPORT_EXPORT_CONTENT_TYPES.xlsx,
      body: Buffer.from("xlsx"),
    };
    const headers: Record<string, string> = {};
    const res = {
      setHeader: (name: string, value: string) => {
        headers[name] = value;
        return res;
      },
    } as unknown as Response;
    const service = { salesExportFile: async () => file } as unknown as ReportsService;
    const controller = new ReportsController(service);

    const body = await controller.salesExport({}, res, undefined, undefined);

    expect(headers["Content-Type"]).toBe(REPORT_EXPORT_CONTENT_TYPES.xlsx);
    expect(headers["Content-Disposition"]).toBe('attachment; filename="sales-report.xlsx"');
    expect(headers["Cache-Control"]).toBe("no-store");
    expect(body).toBe(file.body);
  });

  it("guards every dedicated export endpoint with reports.export", () => {
    for (const method of [ReportsController.prototype.salesExport, ReportsController.prototype.inventoryExport, ReportsController.prototype.staffExport]) {
      const permissions = Reflect.getMetadata(PERMISSIONS_KEY, method) as string[] | undefined;
      expect(permissions).toEqual([PERMISSIONS.reports.export]);
    }
  });
});
