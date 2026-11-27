import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Inject,
  NotFoundException,
  Optional,
  Param,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { PaymentsService, type RecordPaymentInput } from "./payments.service";
import { ReceiptExportService, type ReceiptRequestOptions } from "./receipt-export.service";
import type { InvoiceFormat, PaperWidth } from "./receipt-export.types";
import { resolveReceiptLabels } from "./receipt-labels";
import { PrismaService } from "../prisma/prisma.service";
import { parseDateFilter } from "../common/dto/pagination";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { assertBranchAccess } from "../common/branch-scope";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { parseBody, parseIdempotencyKey } from "../common/input-validation";
import { recordPaymentSchema, refundRequestSchema, taxConfigCreateSchema, taxConfigUpdateSchema, discountCreateSchema } from "../common/write-schemas";

function parsePdfFormat(value: string | undefined): InvoiceFormat {
  if (value === undefined || value === "" || value === "a4") return "a4";
  if (value === "58mm" || value === "80mm") return value;
  throw new BadRequestException("format must be a4, 58mm or 80mm");
}

function parseThermalFormat(value: string | undefined): PaperWidth {
  if (value === undefined || value === "" || value === "80mm") return "80mm";
  if (value === "58mm") return value;
  throw new BadRequestException("format must be 58mm or 80mm");
}

function toOptions(placeOfSupply: string | undefined, hsnSac: string | undefined, phone?: string): ReceiptRequestOptions {
  return {
    ...(placeOfSupply ? { placeOfSupply } : {}),
    ...(hsnSac ? { hsnSac } : {}),
    ...(phone ? { phone } : {}),
  };
}

@ApiTags("payments-and-invoices")
@ApiBearerAuth()
@Controller("payments")
export class PaymentsController {
  constructor(
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Optional() @Inject(PrismaService) private readonly prisma?: PrismaService
  ) {}

  @Post()
  @ApiOperation({ summary: "Record a payment with Idempotency-Key replay protection" })
  @Permissions(PERMISSIONS.payments.create)
  async record(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser, @Req() request: Request) {
    const key = parseIdempotencyKey(request.headers["idempotency-key"]);
    const input: RecordPaymentInput = parseBody(recordPaymentSchema, body);
    await this.payments.assertOrderAccess(input.orderId, user);
    return this.payments.record(input, key, user, {
      ip: request.ip,
      userAgent: request.headers["user-agent"],
    });
  }

  @Get("order/:orderId")
  @Permissions(PERMISSIONS.payments.view)
  async list(@Param("orderId") orderId: string, @CurrentUser() user?: AuthenticatedUser) {
    await this.payments.assertOrderAccess(orderId, user);
    return this.payments.list(orderId);
  }

  @Get("refunds")
  @Permissions(PERMISSIONS.payments.view)
  async listRefunds(@Query("orderId") orderId: string | undefined, @CurrentUser() user?: AuthenticatedUser) {
    if (orderId) await this.payments.assertOrderAccess(orderId, user);
    return this.payments.listRefunds(orderId, user);
  }

  @Post("refund")
  @ApiOperation({ summary: "Refund a payment with Idempotency-Key replay protection" })
  @Permissions(PERMISSIONS.payments.refund)
  async refund(
    @Body() body: unknown,
    @CurrentUser() user?: AuthenticatedUser,
    @Headers("idempotency-key") idempotencyKey?: string
  ) {
    const key = parseIdempotencyKey(idempotencyKey);
    const input = parseBody(refundRequestSchema, body);
    await this.payments.assertOrderAccess(input.orderId, user);
    return this.payments.refund(input, user, key);
  }

  @Get("tax-configs")
  @Permissions(PERMISSIONS.payments.view)
  async taxConfigs(@Query("updatedSince") updatedSince?: string) {
    const since = parseDateFilter(updatedSince, "updatedSince" as never);
    const configs = this.prisma
      ? await this.prisma.taxConfig.findMany({
          ...(since ? { where: { updatedAt: { gt: since } } } : {}),
        })
      : await this.payments.taxConfigs();
    // updatedAt backs incremental sync but was never part of the API shape.
    return configs.map(({ updatedAt: _updatedAt, ...config }) => config);
  }

  @Post("tax-configs")
  @Permissions(PERMISSIONS.settings.manage)
  createTaxConfig(@Body() body: unknown) {
    return this.payments.createTaxConfig(parseBody(taxConfigCreateSchema, body) as Record<string, unknown>);
  }

  @Put("tax-configs/:id")
  @Permissions(PERMISSIONS.settings.manage)
  updateTaxConfig(@Param("id") id: string, @Body() body: unknown) {
    return this.payments.updateTaxConfig(id, parseBody(taxConfigUpdateSchema, body) as Record<string, unknown>);
  }

  @Get("discounts")
  @Permissions(PERMISSIONS.payments.view)
  discounts() {
    return this.payments.discounts();
  }

  @Post("discounts")
  @Permissions(PERMISSIONS.settings.manage)
  createDiscount(@Body() body: unknown) {
    return this.payments.createDiscount(parseBody(discountCreateSchema, body) as Record<string, unknown>);
  }
}

@ApiTags("payments-and-invoices")
@ApiBearerAuth()
@Controller("invoices")
export class InvoicesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ReceiptExportService) private readonly receipts: ReceiptExportService
  ) {}

  /**
   * Resolve invoice → order → branch before returning or rendering anything.
   * Cross-branch access is reported as a missing invoice so it cannot be used
   * to enumerate other branches' documents.
   */
  private async assertInvoiceAccess(
    where: { id: string } | { orderId: string },
    user: AuthenticatedUser | undefined
  ): Promise<void> {
    if (!user) throw new NotFoundException("Invoice not found");
    const invoice = await this.prisma.invoice.findUnique({
      where,
      select: { order: { select: { branchId: true } } },
    });
    if (!invoice) throw new NotFoundException("Invoice not found");
    try {
      assertBranchAccess(user, invoice.order?.branchId);
    } catch (error) {
      if (error instanceof ForbiddenException) throw new NotFoundException("Invoice not found");
      throw error;
    }
  }

  @Get(":id")
  @Permissions(PERMISSIONS.payments.view)
  async get(@Param("id") id: string, @CurrentUser() user?: AuthenticatedUser) {
    await this.assertInvoiceAccess({ id }, user);
    return this.prisma.invoice.findUnique({ where: { id }, include: { order: true } });
  }

  @Get("order/:orderId")
  @Permissions(PERMISSIONS.payments.view)
  async byOrder(@Param("orderId") orderId: string, @CurrentUser() user?: AuthenticatedUser) {
    await this.assertInvoiceAccess({ orderId }, user);
    return this.prisma.invoice.findUnique({ where: { orderId }, include: { order: true } });
  }

  @Get(":id/pdf")
  @ApiOperation({ summary: "Render a GST invoice as A4, 58mm or 80mm PDF bytes" })
  @ApiProduces("application/pdf")
  @Header("Content-Type", "application/pdf")
  @Header("Content-Disposition", 'inline; filename="invoice.pdf"')
  @Permissions(PERMISSIONS.payments.view)
  async pdf(
    @Param("id") id: string,
    @Query("format") format?: string,
    @Query("labels") labels?: string,
    @Query("placeOfSupply") placeOfSupply?: string,
    @Query("hsnSac") hsnSac?: string,
    @Query("locale") locale?: string,
    @Headers("accept-language") acceptLanguage?: string,
    @Req() request?: Request,
    @CurrentUser() user?: AuthenticatedUser
  ): Promise<Buffer> {
    await this.assertInvoiceAccess({ id }, user);
    return this.receipts.renderPdf(
      id,
      parsePdfFormat(format),
      resolveReceiptLabels(labels, acceptLanguage, locale, request),
      toOptions(placeOfSupply, hsnSac)
    );
  }

  @Get(":id/receipt")
  @ApiOperation({ summary: "Render a plain-text ESC-POS-ready 58mm or 80mm receipt" })
  @ApiProduces("text/plain")
  @Header("Content-Type", "text/plain; charset=utf-8")
  @Permissions(PERMISSIONS.payments.view)
  async receipt(
    @Param("id") id: string,
    @Query("format") format?: string,
    @Query("labels") labels?: string,
    @Query("placeOfSupply") placeOfSupply?: string,
    @Query("hsnSac") hsnSac?: string,
    @Query("locale") locale?: string,
    @Headers("accept-language") acceptLanguage?: string,
    @Req() request?: Request,
    @CurrentUser() user?: AuthenticatedUser
  ): Promise<string> {
    await this.assertInvoiceAccess({ id }, user);
    return this.receipts.renderReceipt(
      id,
      parseThermalFormat(format),
      resolveReceiptLabels(labels, acceptLanguage, locale, request),
      toOptions(placeOfSupply, hsnSac)
    );
  }

  @Get(":id/share/whatsapp")
  @ApiOperation({ summary: "Build a WhatsApp share link for an invoice" })
  @Permissions(PERMISSIONS.payments.view)
  async shareWhatsapp(
    @Param("id") id: string,
    @Query("labels") labels?: string,
    @Query("phone") phone?: string,
    @Query("placeOfSupply") placeOfSupply?: string,
    @Query("hsnSac") hsnSac?: string,
    @Query("locale") locale?: string,
    @Headers("accept-language") acceptLanguage?: string,
    @Req() request?: Request,
    @CurrentUser() user?: AuthenticatedUser
  ): Promise<{ url: string }> {
    await this.assertInvoiceAccess({ id }, user);
    const url = await this.receipts.buildShareUrl(
      id,
      resolveReceiptLabels(labels, acceptLanguage, locale, request),
      toOptions(placeOfSupply, hsnSac, phone)
    );
    return { url };
  }
}
