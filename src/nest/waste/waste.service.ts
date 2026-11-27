import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { scopedBranchId } from "../common/branch-scope";
import type { AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { D, str } from "../common/money";
import { PrismaService } from "../prisma/prisma.service";
import {
  parseWasteBody,
  parseWasteQuery,
  wasteUnitCost,
  type WasteQuery,
} from "./waste-values";

const WASTE_INCLUDE = {
  ingredient: { select: { id: true, name: true, unit: true } },
  batch: { select: { id: true, batchCode: true } },
  user: { select: { id: true, name: true } },
} as const;

@Injectable()
export class WasteService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(query: WasteQuery, user?: AuthenticatedUser) {
    const branchId = scopedBranchId(user, query.branchId);
    const records = await this.prisma.wasteRecord.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        ...(query.from || query.to
          ? {
              createdAt: {
                ...(query.from ? { gte: query.from } : {}),
                ...(query.to ? { lte: query.to } : {}),
              },
            }
          : {}),
      },
      include: WASTE_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: query.take,
    });
    return records;
  }

  async create(body: Record<string, unknown>, user?: AuthenticatedUser) {
    const input = parseWasteBody(body);
    const branchId = scopedBranchId(user, input.branchId);
    if (!branchId) throw new BadRequestException("branchId is required");

    const [branch, ingredient] = await Promise.all([
      this.prisma.branch.findFirst({ where: { id: branchId, deletedAt: null }, select: { id: true } }),
      this.prisma.ingredient.findUnique({ where: { id: input.ingredientId }, select: { costPerUnit: true } }),
    ]);
    if (!branch) throw new BadRequestException("Branch not found");
    if (!ingredient) throw new BadRequestException("Ingredient not found");

    const inventoryKey = { branchId_ingredientId: { branchId, ingredientId: input.ingredientId } };
    const inventory = await this.prisma.inventory.findUnique({ where: inventoryKey });
    if (!inventory) throw new NotFoundException("No inventory row for this branch and ingredient");
    if (D(input.quantity).gt(D(inventory.quantity))) {
      throw new BadRequestException("Waste quantity exceeds available inventory");
    }

    const batch = input.batchId
      ? await this.prisma.ingredientBatch.findFirst({
          where: { id: input.batchId, branchId, ingredientId: input.ingredientId },
        })
      : null;
    if (input.batchId && !batch) {
      throw new BadRequestException("Batch not found for this branch and ingredient");
    }
    if (batch && D(input.quantity).gt(D(batch.quantity))) {
      throw new BadRequestException("Waste quantity exceeds available batch quantity");
    }

    const unitCost = wasteUnitCost(batch?.unitCost, ingredient.costPerUnit);
    const quantity = str(D(input.quantity));
    const record = await this.prisma.$transaction(async (tx) => {
      const created = await tx.wasteRecord.create({
        data: {
          branchId,
          ingredientId: input.ingredientId,
          batchId: batch?.id ?? null,
          quantity,
          unitCost,
          reason: input.reason,
          userId: user?.id ?? null,
        },
      });

      await tx.inventory.update({ where: inventoryKey, data: { quantity: { decrement: quantity } } });
      if (batch) {
        await tx.ingredientBatch.update({
          where: { id: batch.id },
          data: { quantity: { decrement: quantity } },
        });
        await tx.batchUsage.create({
          data: {
            batchId: batch.id,
            quantity,
            usageType: "WASTAGE",
            reason: input.reason ?? `WASTAGE:${created.id}`,
            userId: user?.id ?? null,
          },
        });
      }
      await tx.stockAdjustment.create({
        data: {
          branchId,
          ingredientId: input.ingredientId,
          type: "WASTAGE",
          quantity: str(D(quantity).negated()),
          reason: `WASTAGE:${created.id}`,
          userId: user?.id ?? null,
        },
      });
      return created;
    });

    return this.prisma.wasteRecord.findUniqueOrThrow({
      where: { id: record.id },
      include: WASTE_INCLUDE,
    });
  }
}
