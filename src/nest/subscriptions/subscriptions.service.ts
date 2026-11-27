import { Inject, Injectable, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

export interface PlanInput {
  code: string;
  name: string;
  description?: string;
  priceMinor: number;
  currency?: string;
  interval?: string;
  trialDays?: number;
  active?: boolean;
}

export interface FeatureInput {
  featureKey: string;
  limitValue?: number | null;
}

export interface UsageInput {
  metric: string;
  idempotencyKey: string;
  quantity: number;
}

@Injectable()
export class SubscriptionsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  listPlans() {
    return this.prisma.plan.findMany({
      include: { features: true },
      orderBy: { priceMinor: "asc" },
    });
  }

  createPlan(input: PlanInput) {
    return this.prisma.plan.create({ data: input });
  }

  updatePlan(id: string, input: Partial<PlanInput>) {
    return this.prisma.plan.update({ where: { id }, data: input });
  }

  async replaceFeatures(planId: string, features: FeatureInput[]) {
    return this.prisma.$transaction(async (tx) => {
      await tx.planFeature.deleteMany({ where: { planId } });
      await tx.planFeature.createMany({
        data: features.map((feature) => ({
          planId,
          featureKey: feature.featureKey,
          limitValue: feature.limitValue ?? null,
        })),
      });
      return tx.planFeature.findMany({ where: { planId } });
    });
  }

  listTenants() {
    return this.prisma.tenant.findMany({
      include: { subscriptions: { include: { plan: true } }, devices: true },
      orderBy: { name: "asc" },
    });
  }

  createTenant(input: { slug: string; name: string; billingEmail?: string }) {
    return this.prisma.tenant.create({ data: input });
  }

  getSubscription(tenantId: string) {
    return this.prisma.subscription.findFirst({
      where: { tenantId },
      include: { plan: { include: { features: true } }, tenant: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async setSubscription(tenantId: string, planId: string, status = "ACTIVE") {
    const existing = await this.getSubscription(tenantId);
    if (existing) {
      return this.prisma.subscription.update({
        where: { id: existing.id },
        data: { planId, status },
      });
    }
    return this.prisma.subscription.create({ data: { tenantId, planId, status } });
  }

  getFeatures(tenantId: string) {
    return this.prisma.featureGrant.findMany({ where: { tenantId } });
  }

  /** Atomically claims usage and debits the tenant credit balance. */
  listDevices(tenantId: string) {
    return this.prisma.registeredDevice.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
    });
  }

  registerDevice(tenantId: string, input: { deviceId: string; label?: string; role?: string }) {
    return this.prisma.registeredDevice.upsert({
      where: { tenantId_deviceId: { tenantId, deviceId: input.deviceId } },
      create: { ...input, tenantId },
      update: { label: input.label, role: input.role, active: true },
    });
  }

  setDeviceActive(id: string, active: boolean) {
    return this.prisma.registeredDevice.update({ where: { id }, data: { active } });
  }

  async consumeCredits(tenantId: string, input: UsageInput) {
    return this.prisma.$transaction(async (tx) => {
      await tx.usageRecord.create({
        data: {
          tenantId,
          metric: input.metric,
          idempotencyKey: input.idempotencyKey,
          quantity: input.quantity,
        },
      });
      const balance = await tx.creditBalance.findUnique({
        where: { tenantId_metric: { tenantId, metric: input.metric } },
      });
      if (!balance || balance.balance < input.quantity) {
        throw new BadRequestException("Insufficient credits");
      }
      return tx.creditBalance.update({
        where: { tenantId_metric: { tenantId, metric: input.metric } },
        data: { balance: { decrement: input.quantity } },
      });
    });
  }
}
