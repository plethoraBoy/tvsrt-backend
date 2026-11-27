import { BadRequestException, Body, Controller, Get, Inject, Param, Patch, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { SubscriptionsService } from "./subscriptions.service";

const planSchema = z.object({
  code: z.string().min(1).max(64),
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional(),
  priceMinor: z.number().int().nonnegative(),
  currency: z.string().min(3).max(3).optional(),
  interval: z.string().min(1).max(24).optional(),
  trialDays: z.number().int().nonnegative().optional(),
  active: z.boolean().optional(),
});

const featuresSchema = z.object({
  features: z.array(
    z.object({
      featureKey: z.string().min(1).max(120),
      limitValue: z.number().int().nullable().optional(),
    }),
  ),
});

const subscriptionSchema = z.object({
  planId: z.string().min(1),
  status: z.string().min(1).max(32).optional(),
});

const tenantSchema = z.object({
  slug: z.string().min(1).max(80),
  name: z.string().min(1).max(160),
  billingEmail: z.string().email().optional(),
});

const deviceSchema = z.object({
  deviceId: z.string().min(1).max(200),
  label: z.string().max(120).optional(),
  role: z.string().max(80).optional(),
});

const usageSchema = z.object({
  metric: z.string().min(1).max(80),
  idempotencyKey: z.string().min(1).max(200),
  quantity: z.number().int().positive(),
});

function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body);
  if (!result.success) throw new BadRequestException(result.error.issues[0]?.message ?? "Invalid request");
  return result.data;
}

@ApiTags("subscriptions")
@ApiBearerAuth()
@Controller()
export class SubscriptionsController {
  constructor(@Inject(SubscriptionsService) private readonly service: SubscriptionsService) {}

  @Get("plans")
  @Permissions(PERMISSIONS.roles.view)
  plans() {
    return this.service.listPlans();
  }

  @Post("plans")
  @Permissions(PERMISSIONS.roles.create)
  createPlan(@Body() body: unknown) {
    return this.service.createPlan(parse(planSchema, body));
  }

  @Patch("plans/:id")
  @Permissions(PERMISSIONS.roles.update)
  updatePlan(@Param("id") id: string, @Body() body: unknown) {
    return this.service.updatePlan(id, planSchema.partial().parse(body));
  }

  @Put("plans/:id/features")
  @Permissions(PERMISSIONS.roles.update)
  features(@Param("id") id: string, @Body() body: unknown) {
    return this.service.replaceFeatures(id, parse(featuresSchema, body).features);
  }

  @Get("tenants")
  @Permissions(PERMISSIONS.roles.view)
  tenants() {
    return this.service.listTenants();
  }

  @Post("tenants")
  @Permissions(PERMISSIONS.roles.create)
  createTenant(@Body() body: unknown) {
    return this.service.createTenant(parse(tenantSchema, body));
  }

  @Get("tenants/:tenantId/subscription")
  @Permissions(PERMISSIONS.roles.view)
  subscription(@Param("tenantId") tenantId: string) {
    return this.service.getSubscription(tenantId);
  }

  @Put("tenants/:tenantId/subscription")
  @Permissions(PERMISSIONS.roles.update)
  setSubscription(@Param("tenantId") tenantId: string, @Body() body: unknown) {
    const input = parse(subscriptionSchema, body);
    return this.service.setSubscription(tenantId, input.planId, input.status);
  }

  @Get("tenants/:tenantId/features")
  @Permissions(PERMISSIONS.roles.view)
  tenantFeatures(@Param("tenantId") tenantId: string) {
    return this.service.getFeatures(tenantId);
  }

  @Get("tenants/:tenantId/devices")
  @Permissions(PERMISSIONS.roles.view)
  devices(@Param("tenantId") tenantId: string) {
    return this.service.listDevices(tenantId);
  }

  @Post("tenants/:tenantId/devices")
  @Permissions(PERMISSIONS.roles.update)
  registerDevice(@Param("tenantId") tenantId: string, @Body() body: unknown) {
    return this.service.registerDevice(tenantId, parse(deviceSchema, body));
  }

  @Patch("devices/:id")
  @Permissions(PERMISSIONS.roles.update)
  setDeviceActive(@Param("id") id: string, @Body() body: unknown) {
    const active = z.boolean().parse((body as { active?: unknown })?.active);
    return this.service.setDeviceActive(id, active);
  }

  @Post("tenants/:tenantId/usage")
  @Permissions(PERMISSIONS.roles.update)
  usage(@Param("tenantId") tenantId: string, @Body() body: unknown) {
    return this.service.consumeCredits(tenantId, parse(usageSchema, body));
  }
}
