import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { D } from "../common/money";
import {
  DEFAULT_LOYALTY_CONFIG,
  DEFAULT_LOYALTY_RESTAURANT_ID,
  loyaltyConfigResponse,
  parseLoyaltyConfigPatch,
  type LoyaltyConfigValues,
} from "./loyalty-values";

@Injectable()
export class LoyaltyService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private async currentValues(): Promise<LoyaltyConfigValues> {
    const row = await this.prisma.loyaltyProgramConfig.findUnique({
      where: { restaurantId: DEFAULT_LOYALTY_RESTAURANT_ID },
    });
    if (!row) return { ...DEFAULT_LOYALTY_CONFIG };
    return {
      earnRate: D(row.earnRate).toString(),
      redeemRate: D(row.redeemRate).toString(),
      minRedeemPoints: row.minRedeemPoints,
      expiryDays: row.expiryDays,
      active: row.active,
    };
  }

  async get() {
    await this.prisma.loyaltyProgramConfig.upsert({
      where: { restaurantId: DEFAULT_LOYALTY_RESTAURANT_ID },
      update: {},
      create: { restaurantId: DEFAULT_LOYALTY_RESTAURANT_ID },
    });
    const row = await this.prisma.loyaltyProgramConfig.findUniqueOrThrow({
      where: { restaurantId: DEFAULT_LOYALTY_RESTAURANT_ID },
    });
    return loyaltyConfigResponse(row);
  }

  async update(body: Record<string, unknown>) {
    const patch = parseLoyaltyConfigPatch(body);
    const values: LoyaltyConfigValues = { ...(await this.currentValues()), ...patch };
    await this.prisma.loyaltyProgramConfig.upsert({
      where: { restaurantId: DEFAULT_LOYALTY_RESTAURANT_ID },
      update: values,
      create: { restaurantId: DEFAULT_LOYALTY_RESTAURANT_ID, ...values },
    });
    return this.get();
  }
}
