import "reflect-metadata";
import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { parseDateFilter } from "../src/nest/common/dto/pagination.js";

/** The sync filter reuses the existing date parser; only the label differs. */
function parseUpdatedSince(value: string | undefined): Date | undefined {
  return parseDateFilter(value, "updatedSince" as never);
}

describe("mobile POS updatedSince parsing", () => {
  it("treats an absent or empty value as no filter", () => {
    expect(parseUpdatedSince(undefined)).toBeUndefined();
    expect(parseUpdatedSince("")).toBeUndefined();
  });

  it("parses an ISO timestamp into a Date", () => {
    const parsed = parseUpdatedSince("2026-11-27T00:00:00.000Z");
    expect(parsed).toBeInstanceOf(Date);
    expect(parsed?.toISOString()).toBe("2026-11-27T00:00:00.000Z");
  });

  it("rejects invalid dates with a labelled 400", () => {
    let thrown: unknown;
    try {
      parseUpdatedSince("not-a-date");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(BadRequestException);
    expect((thrown as BadRequestException).getStatus()).toBe(400);
    expect((thrown as BadRequestException).message).toContain("updatedSince");
  });

  it("still supports the legacy from/to labels", () => {
    expect(parseDateFilter("2026-01-01", "from")?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(parseDateFilter("2026-01-02", "to")?.toISOString()).toBe("2026-01-02T00:00:00.000Z");
  });
});
