import { Inject, Injectable } from "@nestjs/common";
import { scopedBranchId } from "../common/branch-scope";
import type { AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { PrismaService } from "../prisma/prisma.service";
import { buildReorderAlerts } from "./reorder-alerts";

@Injectable()
export class ReorderAlertsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(user: AuthenticatedUser | undefined, branchId?: string) {
    const scoped = scopedBranchId(user, branchId);
    const rows = await this.prisma.inventory.findMany({
      where: scoped ? { branchId: scoped } : {},
      include: { ingredient: true },
      orderBy: { branchId: "asc" },
    });
    return buildReorderAlerts(
      rows.map((row) => ({
        branchId: row.branchId,
        ingredientId: row.ingredientId,
        name: row.ingredient.name,
        unit: row.ingredient.unit,
        current: row.quantity,
        reorderPoint: row.ingredient.reorderPoint,
        minStock: row.ingredient.minStock,
        leadTimeDays: row.ingredient.leadTimeDays,
      }))
    );
  }
}
