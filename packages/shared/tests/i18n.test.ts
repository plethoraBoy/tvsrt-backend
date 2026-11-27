import { describe, expect, it } from "vitest";
import {
  formatCurrency,
  formatDateTime,
  intlLocale,
  MESSAGES,
  resolveApiMessage,
  resolveLocale,
  translate,
  type TranslationKey,
} from "../src/index";

describe("shared i18n helpers", () => {
  it("resolves browser, storage and regional locale values", () => {
    expect(resolveLocale("ta-IN")).toBe("ta");
    expect(resolveLocale("en-IN")).toBe("en");
    expect(resolveLocale("Tamil")).toBe("ta");
    expect(resolveLocale(undefined)).toBe("en");
    expect(resolveLocale("fr-FR", "ta")).toBe("ta");
    expect(intlLocale("ta")).toBe("ta-IN");
    expect(intlLocale("en")).toBe("en-IN");
  });

  it("translates both catalogs and falls back without rendering a raw key", () => {
    expect(translate("en", "nav.dashboard")).toBe("Dashboard");
    expect(translate("ta", "nav.dashboard")).toBe("டாஷ்போர்டு");
    expect(translate("ta", "definitely.missing.key" as TranslationKey)).toBe(
      "definitely.missing.key",
    );
  });

  it("interpolates values without concatenating translated fragments", () => {
    expect(translate("en", "a11y.digit", { index: 2, total: 6 })).toBe("Digit 2 of 6");
    expect(translate("ta", "a11y.digit", { index: 2, total: 6 })).toContain("2");
    expect(translate("ta", "a11y.digit", { index: 2, total: 6 })).toContain("6");
  });

  it("formats money and dates with locale-aware Intl rules", () => {
    expect(formatCurrency(1234.5, "en")).toContain("₹");
    expect(formatCurrency(1234.5, "ta")).toContain("₹");
    expect(formatDateTime("2026-01-02T03:04:00Z", "en")).toContain("8:34");
    expect(formatDateTime("2026-01-02T03:04:00Z", "ta")).toBeTruthy();
    expect(
      formatDateTime("2026-01-02T03:04:00Z", "en", {
        timeZone: "UTC",
        dateStyle: "medium",
        timeStyle: "short",
      }),
    ).toContain("3:04");
  });

  it("keeps every catalog value non-empty", () => {
    const visit = (value: unknown, path: string): void => {
      if (typeof value === "string") {
        expect(value.trim(), path).not.toBe("");
        return;
      }
      if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) visit(child, path ? `${path}.${key}` : key);
      }
    };
    visit(MESSAGES.en, "en");
    visit(MESSAGES.ta, "ta");
  });
});

describe("resolveApiMessage", () => {
  it("maps stable codes before HTTP status", () => {
    expect(
      resolveApiMessage("en", {
        response: { status: 500, data: { code: "notFound", message: "raw" } },
      }),
    ).toBe(MESSAGES.en.api.errors.notFound);
    expect(
      resolveApiMessage("ta", {
        response: { status: 409, data: { code: "conflict", message: "raw" } },
      }),
    ).toBe(MESSAGES.ta.api.errors.conflict);
  });

  it("maps common HTTP statuses", () => {
    expect(resolveApiMessage("en", { response: { status: 401 } })).toBe(
      MESSAGES.en.api.errors.unauthorized,
    );
    expect(resolveApiMessage("ta", { response: { status: 404 } })).toBe(
      MESSAGES.ta.api.errors.notFound,
    );
    expect(resolveApiMessage("en", { statusCode: 422 })).toBe(
      MESSAGES.en.api.errors.validationFailed,
    );
  });

  it("never leaks backend free text or implementation details", () => {
    const dirty = {
      response: { status: 500, data: { message: "Prisma SQL syntax error at line 42" } },
    };
    const english = resolveApiMessage("en", dirty);
    const tamil = resolveApiMessage("ta", dirty);
    expect(english).not.toContain("Prisma");
    expect(english).toBe(MESSAGES.en.api.errors.internal);
    expect(tamil).toBe(MESSAGES.ta.api.errors.internal);
    expect(resolveApiMessage("ta", { code: "ERR_NETWORK" })).toBe(
      MESSAGES.ta.api.errors.network,
    );
  });

  it("reads backend codes from this repo's ApiError payload shape", () => {
    const apiError = {
      message: "API request failed with status 503",
      status: 503,
      code: "API_ERROR",
      payload: {
        statusCode: 503,
        code: "dbOutdated",
        message: "Database schema is out of date",
      },
    };

    expect(resolveApiMessage("en", apiError)).toBe(MESSAGES.en.api.errors.dbOutdated);
    expect(resolveApiMessage("ta", apiError)).toBe(MESSAGES.ta.api.errors.dbOutdated);
    expect(resolveApiMessage("en", { status: 0, code: "NETWORK_ERROR" })).toBe(
      MESSAGES.en.api.errors.network,
    );
    expect(resolveApiMessage("ta", { status: 0, code: "TIMEOUT" })).toBe(
      MESSAGES.ta.api.errors.timeout,
    );
  });
});
