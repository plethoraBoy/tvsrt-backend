import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";

type BodyValues = Record<string, unknown>;

function readString(body: BodyValues, key: string): string {
  const value = body[key];
  if (typeof value !== "string") throw new BadRequestException(`${key} must be a string`);
  return value.trim();
}

function readNullableString(body: BodyValues, key: string): string | null {
  const value = body[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new BadRequestException(`${key} must be a string or null`);
  return value.trim() === "" ? null : value.trim();
}

function readNumber(body: BodyValues, key: string): number {
  const raw = body[key];
  const value = typeof raw === "string" ? Number(raw) : raw;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new BadRequestException(`${key} must be a number`);
  }
  return value;
}

function readBoolean(body: BodyValues, key: string, fallback: boolean): boolean {
  if (!(key in body)) return fallback;
  const value = body[key];
  if (typeof value !== "boolean") throw new BadRequestException(`${key} must be a boolean`);
  return value;
}

function readDayOfWeek(body: BodyValues): number {
  const value = readNumber(body, "dayOfWeek");
  if (!Number.isInteger(value) || value < 0 || value > 6) {
    throw new BadRequestException("dayOfWeek must be between 0 and 6");
  }
  return value;
}

function readMinute(body: BodyValues, key: string): number {
  const value = readNumber(body, key);
  if (!Number.isInteger(value) || value < 0 || value > 1440) {
    throw new BadRequestException(`${key} must be between 0 and 1440`);
  }
  return value;
}

@ApiTags("menu-schedules")
@ApiBearerAuth()
@Controller("menu-items/:itemId/schedules")
export class MenuSchedulesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private async assertItem(itemId: string): Promise<void> {
    const item = await this.prisma.menuItem.findFirst({
      where: { id: itemId, deletedAt: null },
      select: { id: true },
    });
    if (!item) throw new NotFoundException("Menu item not found");
  }

  private async assertSchedule(itemId: string, scheduleId: string): Promise<void> {
    const schedule = await this.prisma.menuAvailabilitySchedule.findFirst({
      where: { id: scheduleId, menuItemId: itemId },
      select: { id: true },
    });
    if (!schedule) throw new NotFoundException("Schedule not found");
  }

  private async resolveBranchId(body: BodyValues): Promise<string | null> {
    const branchId = readNullableString(body, "branchId");
    if (!branchId) return null;
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, deletedAt: null },
      select: { id: true },
    });
    if (!branch) throw new BadRequestException("Unknown branch");
    return branchId;
  }

  @Get()
  @ApiOperation({ summary: "List availability schedules for a menu item" })
  @Permissions(PERMISSIONS.menu.view)
  async list(@Param("itemId") itemId: string, @Query("branchId") branchId?: string) {
    await this.assertItem(itemId);
    return this.prisma.menuAvailabilitySchedule.findMany({
      where: {
        menuItemId: itemId,
        ...(branchId ? { branchId } : {}),
      },
      include: { branch: { select: { id: true, name: true } } },
      orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
    });
  }

  @Post()
  @ApiOperation({ summary: "Create an availability schedule" })
  @Permissions(PERMISSIONS.menu.manage)
  async create(@Param("itemId") itemId: string, @Body() body: BodyValues) {
    await this.assertItem(itemId);
    const branchId = await this.resolveBranchId(body);
    const dayOfWeek = readDayOfWeek(body);
    const startMinute = readMinute(body, "startMinute");
    const endMinute = readMinute(body, "endMinute");
    if (endMinute <= startMinute) throw new BadRequestException("endMinute must be after startMinute");

    const data: Prisma.MenuAvailabilityScheduleUncheckedCreateInput = {
      menuItemId: itemId,
      dayOfWeek,
      startMinute,
      endMinute,
      enabled: readBoolean(body, "enabled", true),
    };
    if (branchId !== null) data.branchId = branchId;

    return this.prisma.menuAvailabilitySchedule.create({ data });
  }

  @Put(":scheduleId")
  @ApiOperation({ summary: "Update an availability schedule" })
  @Permissions(PERMISSIONS.menu.manage)
  async update(@Param("itemId") itemId: string, @Param("scheduleId") scheduleId: string, @Body() body: BodyValues) {
    await this.assertSchedule(itemId, scheduleId);
    const data: Prisma.MenuAvailabilityScheduleUncheckedUpdateInput = {};

    if ("branchId" in body) {
      const branchId = await this.resolveBranchId(body);
      data.branchId = branchId;
    }
    if ("dayOfWeek" in body) data.dayOfWeek = readDayOfWeek(body);
    if ("startMinute" in body) data.startMinute = readMinute(body, "startMinute");
    if ("endMinute" in body) data.endMinute = readMinute(body, "endMinute");
    if ("enabled" in body) data.enabled = readBoolean(body, "enabled", true);

    const nextStart = data.startMinute ?? (await this.prisma.menuAvailabilitySchedule.findUniqueOrThrow({ where: { id: scheduleId } })).startMinute;
    const nextEnd = data.endMinute ?? (await this.prisma.menuAvailabilitySchedule.findUniqueOrThrow({ where: { id: scheduleId } })).endMinute;
    if (nextEnd <= nextStart) throw new BadRequestException("endMinute must be after startMinute");

    return this.prisma.menuAvailabilitySchedule.update({ where: { id: scheduleId }, data });
  }

  @Delete(":scheduleId")
  @ApiOperation({ summary: "Delete an availability schedule" })
  @Permissions(PERMISSIONS.menu.manage)
  async remove(@Param("itemId") itemId: string, @Param("scheduleId") scheduleId: string) {
    await this.assertSchedule(itemId, scheduleId);
    return this.prisma.menuAvailabilitySchedule.delete({ where: { id: scheduleId } });
  }
}

@ApiTags("branch-prices")
@ApiBearerAuth()
@Controller("menu-items/:itemId/branch-prices")
export class BranchMenuPricesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private async assertItem(itemId: string): Promise<void> {
    const item = await this.prisma.menuItem.findFirst({
      where: { id: itemId, deletedAt: null },
      select: { id: true },
    });
    if (!item) throw new NotFoundException("Menu item not found");
  }

  @Get()
  @ApiOperation({ summary: "List branch-specific prices for a menu item" })
  @Permissions(PERMISSIONS.menu.view)
  async list(@Param("itemId") itemId: string) {
    await this.assertItem(itemId);
    return this.prisma.branchMenuPrice.findMany({
      where: { menuItemId: itemId },
      include: { branch: { select: { id: true, name: true, code: true } } },
      orderBy: { branch: { name: "asc" } },
    });
  }

  @Put(":branchId")
  @ApiOperation({ summary: "Create or update a branch-specific price" })
  @Permissions(PERMISSIONS.menu.manage)
  async upsert(@Param("itemId") itemId: string, @Param("branchId") branchId: string, @Body() body: BodyValues) {
    await this.assertItem(itemId);
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, deletedAt: null },
      select: { id: true },
    });
    if (!branch) throw new NotFoundException("Branch not found");

    const price = readNumber(body, "price");
    if (price < 0) throw new BadRequestException("price cannot be negative");

    const data = { price, active: readBoolean(body, "active", true) };
    return this.prisma.branchMenuPrice.upsert({
      where: { branchId_menuItemId: { branchId, menuItemId: itemId } },
      create: { branchId, menuItemId: itemId, ...data },
      update: data,
    });
  }

  @Delete(":branchId")
  @ApiOperation({ summary: "Remove a branch-specific price" })
  @Permissions(PERMISSIONS.menu.manage)
  async remove(@Param("itemId") itemId: string, @Param("branchId") branchId: string) {
    await this.assertItem(itemId);
    return this.prisma.branchMenuPrice.deleteMany({ where: { menuItemId: itemId, branchId } });
  }
}

@ApiTags("menu-images")
@ApiBearerAuth()
@Controller("menu-items/:itemId/image")
export class MenuItemImageController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: "Get menu item image metadata" })
  @Permissions(PERMISSIONS.menu.view)
  async get(@Param("itemId") itemId: string) {
    const item = await this.prisma.menuItem.findFirst({
      where: { id: itemId, deletedAt: null },
      select: { imageUrl: true, imageAlt: true, imageCredit: true },
    });
    if (!item) throw new NotFoundException("Menu item not found");
    return item;
  }

  @Put()
  @ApiOperation({ summary: "Update menu item image metadata" })
  @Permissions(PERMISSIONS.menu.manage)
  async update(@Param("itemId") itemId: string, @Body() body: BodyValues) {
    await this.prisma.menuItem.findFirstOrThrow({ where: { id: itemId, deletedAt: null }, select: { id: true } });
    const data: Prisma.MenuItemUncheckedUpdateInput = {};
    if ("imageUrl" in body) data.imageUrl = readNullableString(body, "imageUrl");
    if ("imageAlt" in body) data.imageAlt = readNullableString(body, "imageAlt");
    if ("imageCredit" in body) data.imageCredit = readNullableString(body, "imageCredit");

    return this.prisma.menuItem.update({
      where: { id: itemId },
      data,
      select: { imageUrl: true, imageAlt: true, imageCredit: true },
    });
  }
}

@ApiTags("menu-images")
@ApiBearerAuth()
@Controller("categories/:categoryId/image")
export class MenuCategoryImageController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: "Get menu category image metadata" })
  @Permissions(PERMISSIONS.menu.view)
  async get(@Param("categoryId") categoryId: string) {
    const category = await this.prisma.menuCategory.findFirst({
      where: { id: categoryId, deletedAt: null },
      select: { imageUrl: true, imageAlt: true, imageCredit: true },
    });
    if (!category) throw new NotFoundException("Category not found");
    return category;
  }

  @Put()
  @ApiOperation({ summary: "Update menu category image metadata" })
  @Permissions(PERMISSIONS.menu.manage)
  async update(@Param("categoryId") categoryId: string, @Body() body: BodyValues) {
    await this.prisma.menuCategory.findFirstOrThrow({ where: { id: categoryId, deletedAt: null }, select: { id: true } });
    const data: Prisma.MenuCategoryUncheckedUpdateInput = {};
    if ("imageUrl" in body) data.imageUrl = readNullableString(body, "imageUrl");
    if ("imageAlt" in body) data.imageAlt = readNullableString(body, "imageAlt");
    if ("imageCredit" in body) data.imageCredit = readNullableString(body, "imageCredit");

    return this.prisma.menuCategory.update({
      where: { id: categoryId },
      data,
      select: { imageUrl: true, imageAlt: true, imageCredit: true },
    });
  }
}
