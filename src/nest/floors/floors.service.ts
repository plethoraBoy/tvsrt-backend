import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService, type AuditContext } from "../audit/audit.service";
import type {
  CreateTableInput,
  MergeTablesInput,
  MoveTableToFloorInput,
  SaveLayoutInput,
  UnmergeTablesInput,
  UpdatePositionInput,
} from "./floors.schemas";
import {
  groupForTable,
  mergeSettingKey,
  MERGE_SETTING_PREFIX,
  parseMergeGroups,
  removeMergeGroup,
  serializeMergeGroups,
  upsertMergeGroup,
  type MergeGroup,
} from "./merge-state";
import { isActiveOrderStatus } from "./order-status";

@Injectable()
export class FloorsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  private async readGroups(tx: Prisma.TransactionClient, branchId: string): Promise<MergeGroup[]> {
    const setting = await tx.setting.findUnique({ where: { key: mergeSettingKey(branchId) } });
    return parseMergeGroups(setting?.value);
  }

  private async writeGroups(tx: Prisma.TransactionClient, branchId: string, groups: MergeGroup[]): Promise<void> {
    const key = mergeSettingKey(branchId);
    const value = serializeMergeGroups(groups);
    await tx.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  }

  private async findGroupEverywhere(
    tx: Prisma.TransactionClient,
    groupId: string
  ): Promise<{ group: MergeGroup; branchId: string; groups: MergeGroup[] } | null> {
    const settings = await tx.setting.findMany({ where: { key: { startsWith: MERGE_SETTING_PREFIX } } });
    for (const setting of settings) {
      const groups = parseMergeGroups(setting.value);
      const group = groups.find((candidate) => candidate.id === groupId);
      if (group) {
        return { group, branchId: setting.key.slice(MERGE_SETTING_PREFIX.length), groups };
      }
    }
    return null;
  }

  private async activeOrderCount(tx: Prisma.TransactionClient, tableId: string): Promise<number> {
    const orders = await tx.order.findMany({
      where: { tableId, deletedAt: null },
      select: { status: true },
    });
    return orders.filter((order) => isActiveOrderStatus(order.status)).length;
  }

  async createTable(
    input: CreateTableInput,
    context: AuditContext = {},
    branchId?: string | null
  ) {
    const floor = await this.prisma.floor.findUnique({ where: { id: input.floorId } });
    if (!floor) throw new NotFoundException(`Floor ${input.floorId} not found`);
    if (branchId && floor.branchId !== branchId) {
      throw new ForbiddenException("Tables can only be added to a floor in your branch");
    }

    const [duplicateNumber, occupiedPosition] = await Promise.all([
      this.prisma.diningTable.findFirst({
        where: { floorId: input.floorId, number: input.number },
      }),
      this.prisma.diningTable.findFirst({
        where: { floorId: input.floorId, posX: input.posX, posY: input.posY },
      }),
    ]);
    if (duplicateNumber) {
      throw new ConflictException("A table with this number already exists on this floor");
    }
    if (occupiedPosition) {
      throw new ConflictException("That position on the floor is already occupied");
    }

    const table = await this.prisma.diningTable.create({ data: { ...input } });
    await this.audit.record("CREATE", "DiningTable", table.id, table, context);
    return table;
  }

  async setTablePosition(id: string, input: UpdatePositionInput, context: AuditContext = {}) {
    const table = await this.prisma.diningTable.findUnique({ where: { id } });
    if (!table) throw new NotFoundException(`Dining table ${id} not found`);

    const updated = await this.prisma.diningTable.update({
      where: { id },
      data: {
        posX: input.posX,
        posY: input.posY,
        ...(input.shape ? { shape: input.shape } : {}),
      },
    });
    await this.audit.record("UPDATE", "DiningTable", id, { posX: input.posX, posY: input.posY, shape: input.shape }, context);
    return updated;
  }

  async saveLayout(input: SaveLayoutInput, context: AuditContext = {}) {
    const floor = await this.prisma.floor.findUnique({ where: { id: input.floorId } });
    if (!floor) throw new NotFoundException(`Floor ${input.floorId} not found`);

    const ids = input.positions.map((position) => position.id);
    const matching = await this.prisma.diningTable.count({ where: { id: { in: ids }, floorId: input.floorId } });
    if (matching !== ids.length) throw new BadRequestException("All tables must belong to the selected floor");

    await this.prisma.$transaction(async (tx) => {
      for (const position of input.positions) {
        await tx.diningTable.update({
          where: { id: position.id },
          data: {
            posX: position.posX,
            posY: position.posY,
            ...(position.shape ? { shape: position.shape } : {}),
          },
        });
      }
    });
    await this.audit.record("UPDATE", "Floor", input.floorId, { positions: input.positions }, context);
    return this.prisma.diningTable.findMany({ where: { floorId: input.floorId }, orderBy: { number: "asc" } });
  }

  async moveTableToFloor(id: string, input: MoveTableToFloorInput, context: AuditContext = {}) {
    const [table, targetFloor] = await Promise.all([
      this.prisma.diningTable.findUnique({ where: { id }, include: { floor: true } }),
      this.prisma.floor.findUnique({ where: { id: input.floorId } }),
    ]);
    if (!table) throw new NotFoundException(`Dining table ${id} not found`);
    if (!targetFloor) throw new NotFoundException(`Floor ${input.floorId} not found`);
    if (table.floor.branchId !== targetFloor.branchId) throw new BadRequestException("Tables cannot be moved between branches");
    if (table.floorId === input.floorId) return table;

    const collision = await this.prisma.diningTable.findFirst({
      where: { floorId: input.floorId, number: table.number, id: { not: id } },
    });
    if (collision) throw new ConflictException("A table with this number already exists on the target floor");

    const updated = await this.prisma.diningTable.update({ where: { id }, data: { floorId: input.floorId } });
    await this.audit.record("UPDATE", "DiningTable", id, { fromFloorId: table.floorId, toFloorId: input.floorId }, context);
    return updated;
  }

  async mergeTables(input: MergeTablesInput, context: AuditContext = {}) {
    const result = await this.prisma.$transaction(async (tx) => {
      const tables = await tx.diningTable.findMany({
        where: { id: { in: input.tableIds } },
        include: { floor: true },
      });
      if (tables.length !== input.tableIds.length) throw new NotFoundException("One or more tables were not found");

      const floorIds = new Set(tables.map((table) => table.floorId));
      if (floorIds.size !== 1) throw new BadRequestException("Merged tables must belong to the same floor");

      const floorId = tables[0].floorId;
      const branchId = tables[0].floor.branchId;
      const primaryTableId = input.primaryTableId ?? input.tableIds[0];
      if (!input.tableIds.includes(primaryTableId)) throw new BadRequestException("Primary table must be part of the merge");

      const groups = await this.readGroups(tx, branchId);
      const conflicting = input.tableIds.filter((tableId) => !!groupForTable(groups, tableId));
      if (conflicting.length > 0) throw new BadRequestException("One or more tables are already merged");

      const group: MergeGroup = {
        id: randomUUID(),
        branchId,
        floorId,
        tableIds: [...input.tableIds],
        primaryTableId,
        createdAt: new Date().toISOString(),
      };
      const guestIds = group.tableIds.filter((tableId) => tableId !== primaryTableId);
      await tx.diningTable.updateMany({ where: { id: { in: guestIds } }, data: { status: "MERGED" } });

      const active = await this.activeOrderCount(tx, primaryTableId);
      await tx.diningTable.update({
        where: { id: primaryTableId },
        data: { status: active > 0 ? "OCCUPIED" : "AVAILABLE" },
      });
      await this.writeGroups(tx, branchId, upsertMergeGroup(groups, group));

      return {
        group,
        tables: await tx.diningTable.findMany({ where: { id: { in: group.tableIds } }, orderBy: { number: "asc" } }),
      };
    });

    await this.audit.record("CREATE", "TableMergeGroup", result.group.id, result, context);
    return result;
  }

  async unmergeTables(input: UnmergeTablesInput, context: AuditContext = {}) {
    const group = await this.prisma.$transaction(async (tx) => {
      const found = await this.findGroupEverywhere(tx, input.groupId);
      if (!found) throw new NotFoundException(`Merge group ${input.groupId} not found`);

      const remainingGroups = removeMergeGroup(found.groups, found.group.id);
      await this.writeGroups(tx, found.branchId, remainingGroups);

      for (const tableId of found.group.tableIds) {
        const table = await tx.diningTable.findUnique({ where: { id: tableId } });
        if (!table) continue;
        const otherGroup = groupForTable(remainingGroups, tableId);
        const active = await this.activeOrderCount(tx, tableId);
        const status = otherGroup && otherGroup.primaryTableId !== tableId
          ? "MERGED"
          : active > 0
            ? "OCCUPIED"
            : "AVAILABLE";
        await tx.diningTable.update({ where: { id: tableId }, data: { status } });
      }
      return found.group;
    });

    await this.audit.record("DELETE", "TableMergeGroup", group.id, group, context);
    return group;
  }

  async listMergeGroups(floorId?: string) {
    const settings = await this.prisma.setting.findMany({ where: { key: { startsWith: MERGE_SETTING_PREFIX } } });
    const groups = settings.flatMap((setting) => parseMergeGroups(setting.value));
    return floorId ? groups.filter((group) => group.floorId === floorId) : groups;
  }
}
