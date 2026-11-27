import { ArgumentsHost, BadRequestException, ForbiddenException, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { AllExceptionsFilter } from "./all-exceptions.filter";
import { codeForStatus } from "../i18n";

function invoke(exception: unknown, headers: Record<string, unknown> = { "accept-language": "ta-IN" }) {
  const json = vi.fn();
  const status = vi.fn((_code: number) => ({ json }));
  const request = { method: "GET", url: "/api/probe", headers };
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;

  const errorSpy = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  try {
    new AllExceptionsFilter().catch(exception, host);
  } finally {
    errorSpy.mockRestore();
  }
  expect(status).toHaveBeenCalledTimes(1);
  return { response: json.mock.calls[0][0] as Record<string, unknown>, statusCode: status.mock.calls[0][0] };
}

describe("stable API error codes", () => {
  it("maps HTTP statuses to the documented code set", () => {
    expect(codeForStatus(400)).toBe("badRequest");
    expect(codeForStatus(401)).toBe("unauthorized");
    expect(codeForStatus(403)).toBe("forbidden");
    expect(codeForStatus(404)).toBe("notFound");
    expect(codeForStatus(409)).toBe("conflict");
    expect(codeForStatus(422)).toBe("validationFailed");
    expect(codeForStatus(418)).toBe("badRequest");
    expect(codeForStatus(500)).toBe("internal");
  });

  it("keeps the legacy response fields and adds a stable code", () => {
    const { response, statusCode } = invoke(new NotFoundException("api.errors.orderNotFound"));
    expect(statusCode).toBe(404);
    expect(response).toMatchObject({
      statusCode: 404,
      code: "notFound",
      error: "NOT_FOUND",
      path: "/api/probe",
    });
    expect(response.message).toBe("ஆர்டர் காணப்படவில்லை.");
    expect(typeof response.timestamp).toBe("string");
  });

  it("localizes free-text exceptions through the status fallback without leaking the raw text", () => {
    const { response } = invoke(new ForbiddenException("Very internal English detail"));
    expect(response.code).toBe("forbidden");
    expect(response.message).toBe("இதைச் செய்ய உங்களுக்கு அனுமதி இல்லை.");
    expect(JSON.stringify(response)).not.toContain("Very internal English detail");
  });

  it("keeps validation arrays readable but gives them the validationFailed code", () => {
    const { response } = invoke(new BadRequestException(["email must be an email", "name is required"]));
    expect(response.code).toBe("validationFailed");
    expect(response.message).toEqual(["email must be an email", "name is required"]);
  });

  it("maps Prisma errors to stable codes and localized messages", () => {
    const missing = new Prisma.PrismaClientKnownRequestError("raw prisma detail", {
      code: "P2025",
      clientVersion: "6.19.0",
    });
    const duplicate = new Prisma.PrismaClientKnownRequestError("raw prisma detail", {
      code: "P2002",
      clientVersion: "6.19.0",
    });
    const outdated = new Prisma.PrismaClientKnownRequestError("raw prisma detail", {
      code: "P2022",
      clientVersion: "6.19.0",
    });

    expect(invoke(missing)).toMatchObject({
      statusCode: 404,
      response: { code: "notFound", message: "கோரிய உருப்படி காணப்படவில்லை." },
    });
    expect(invoke(duplicate)).toMatchObject({
      statusCode: 409,
      response: { code: "conflict", message: "இந்த உருப்படி ஏற்கனவே உள்ளது." },
    });
    expect(invoke(outdated)).toMatchObject({
      statusCode: 503,
      response: { code: "dbOutdated" },
    });
  });

  it("defaults to English when no locale hint is present", () => {
    const { response } = invoke(new BadRequestException("api.errors.csvRequired"), {});
    expect(response.code).toBe("badRequest");
    expect(response.message).toBe("CSV content is required.");
  });
});
