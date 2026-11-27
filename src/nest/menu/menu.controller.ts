import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Res,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { ReadCacheService, stableCacheKey } from "../common/cache.service";
import { createdAtRange, parseDateFilter, resolvePagination } from "../common/dto/pagination";
import {
  CreateMenuCategoryDto,
  CreateMenuItemDto,
  UpdateMenuCategoryDto,
  UpdateMenuItemDto,
} from "../common/dto/menu.dto";

type BodyValues = Record<string, unknown>;

// Explicit DTOs for the four write routes below. expectedType guarantees the
// body is validated against the enumerated DTO even if a caller changes the
// handler signature; other menu write routes keep their existing raw bodies.
const createCategoryPipe = new ValidationPipe({ whitelist: true, transform: true, expectedType: CreateMenuCategoryDto });
const updateCategoryPipe = new ValidationPipe({ whitelist: true, transform: true, expectedType: UpdateMenuCategoryDto });
const createItemPipe = new ValidationPipe({ whitelist: true, transform: true, expectedType: CreateMenuItemDto });
const updateItemPipe = new ValidationPipe({ whitelist: true, transform: true, expectedType: UpdateMenuItemDto });

@ApiTags("menu")
@ApiBearerAuth()
@Controller("categories")
export class CategoriesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ReadCacheService) private readonly cache: ReadCacheService
  ) {}

  @Get()
  @Permissions(PERMISSIONS.menu.view)
  async list(
    @Query("search") search: string | undefined,
    @Query("from") from: string | undefined,
    @Query("to") to: string | undefined,
    @Query("updatedSince") updatedSince: string | undefined,
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Res({ passthrough: true }) response: Response
  ) {
    const pagination = resolvePagination({ page, pageSize });
    // Same parser as from/to; the cast only supplies a meaningful error label.
    const since = parseDateFilter(updatedSince, "updatedSince" as never);
    const where: Prisma.MenuCategoryWhereInput = {
      deletedAt: null,
      ...(search ? { name: { contains: search } } : {}),
      ...createdAtRange(parseDateFilter(from, "from"), parseDateFilter(to, "to")),
      ...(since ? { updatedAt: { gt: since } } : {}),
    };
    const key = stableCacheKey({ search, from, to, updatedSince, page, pageSize });
    const result = await this.cache.getOrSet("categories", key, async () => {
      const [items, total] = await Promise.all([
        this.prisma.menuCategory.findMany({
          where,
          include: { children: true, items: true },
          orderBy: { sortOrder: "asc" },
          ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
        }),
        pagination ? this.prisma.menuCategory.count({ where }) : Promise.resolve(null),
      ]);
      return { items, total };
    });
    if (pagination && result.total !== null) response.setHeader("X-Total-Count", String(result.total));
    return result.items;
  }

  @Post()
  @Permissions(PERMISSIONS.menu.manage)
  create(@Body(createCategoryPipe) body: CreateMenuCategoryDto) {
    return this.prisma.menuCategory.create({ data: body as unknown as Prisma.MenuCategoryUncheckedCreateInput });
  }

  @Put(":id")
  @Permissions(PERMISSIONS.menu.manage)
  update(@Param("id") id: string, @Body(updateCategoryPipe) body: UpdateMenuCategoryDto) {
    return this.prisma.menuCategory.update({
      where: { id },
      data: body as unknown as Prisma.MenuCategoryUncheckedUpdateInput,
    });
  }

  @Delete(":id")
  @Permissions(PERMISSIONS.menu.manage)
  remove(@Param("id") id: string) {
    return this.prisma.menuCategory.update({ where: { id }, data: { deletedAt: new Date() } });
  }
}

@ApiTags("menu")
@ApiBearerAuth()
@Controller("menu-items")
export class MenuItemsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ReadCacheService) private readonly cache: ReadCacheService
  ) {}

  @Get()
  @ApiOperation({ summary: "Search the menu" })
  @Permissions(PERMISSIONS.menu.view)
  async list(
    @Query("categoryId") categoryId: string | undefined,
    @Query("search") search: string | undefined,
    @Query("from") from: string | undefined,
    @Query("to") to: string | undefined,
    @Query("updatedSince") updatedSince: string | undefined,
    @Query("page") page: string | undefined,
    @Query("pageSize") pageSize: string | undefined,
    @Res({ passthrough: true }) response: Response
  ) {
    const pagination = resolvePagination({ page, pageSize });
    const since = parseDateFilter(updatedSince, "updatedSince" as never);
    const where: Prisma.MenuItemWhereInput = {
      deletedAt: null,
      ...(categoryId ? { categoryId } : {}),
      ...(search ? { name: { contains: search } } : {}),
      ...createdAtRange(parseDateFilter(from, "from"), parseDateFilter(to, "to")),
      ...(since ? { updatedAt: { gt: since } } : {}),
    };
    const key = stableCacheKey({ categoryId, search, from, to, updatedSince, page, pageSize });
    const result = await this.cache.getOrSet("menu-items", key, async () => {
      const [items, total] = await Promise.all([
        this.prisma.menuItem.findMany({
          where,
          include: { category: true, variants: true, addonGroups: { include: { addonGroup: { include: { addons: true } } } } },
          orderBy: { name: "asc" },
          ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
        }),
        pagination ? this.prisma.menuItem.count({ where }) : Promise.resolve(null),
      ]);
      return { items, total };
    });
    if (pagination && result.total !== null) response.setHeader("X-Total-Count", String(result.total));
    return result.items;
  }

  @Get("addon-groups")
  @Permissions(PERMISSIONS.menu.view)
  addonGroups() {
    return this.prisma.addonGroup.findMany({ include: { addons: true } });
  }

  @Post("addon-groups")
  @Permissions(PERMISSIONS.menu.manage)
  createAddonGroup(@Body() body: BodyValues) {
    return this.prisma.addonGroup.create({ data: body as unknown as Prisma.AddonGroupUncheckedCreateInput });
  }

  @Put("addon-groups/:gid")
  @ApiOperation({ summary: "Update an add-on group" })
  @Permissions(PERMISSIONS.menu.manage)
  updateAddonGroup(@Param("gid") gid: string, @Body() body: BodyValues) {
    return this.prisma.addonGroup.update({
      where: { id: gid },
      data: body as unknown as Prisma.AddonGroupUncheckedUpdateInput,
    });
  }

  @Delete("addon-groups/:gid")
  @ApiOperation({ summary: "Delete an add-on group" })
  @Permissions(PERMISSIONS.menu.manage)
  removeAddonGroup(@Param("gid") gid: string) {
    return this.prisma.addonGroup.delete({ where: { id: gid } });
  }

  @Post("addon-groups/:gid/addons")
  @Permissions(PERMISSIONS.menu.manage)
  createAddon(@Param("gid") gid: string, @Body() body: BodyValues) {
    return this.prisma.addon.create({
      data: { ...(body as unknown as Prisma.AddonUncheckedCreateInput), groupId: gid },
    });
  }

  @Put("addons/:aid")
  @ApiOperation({ summary: "Update an add-on" })
  @Permissions(PERMISSIONS.menu.manage)
  updateAddon(@Param("aid") aid: string, @Body() body: BodyValues) {
    return this.prisma.addon.update({
      where: { id: aid },
      data: body as unknown as Prisma.AddonUncheckedUpdateInput,
    });
  }

  @Delete("addons/:aid")
  @ApiOperation({ summary: "Delete an add-on" })
  @Permissions(PERMISSIONS.menu.manage)
  removeAddon(@Param("aid") aid: string) {
    return this.prisma.addon.delete({ where: { id: aid } });
  }

  @Get(":id")
  @Permissions(PERMISSIONS.menu.view)
  get(@Param("id") id: string) {
    return this.prisma.menuItem.findUnique({
      where: { id },
      include: {
        category: true,
        variants: true,
        addonGroups: { include: { addonGroup: { include: { addons: true } } } },
        recipes: { include: { items: { include: { ingredient: true } } } },
      },
    });
  }

  @Post()
  @Permissions(PERMISSIONS.menu.manage)
  create(@Body(createItemPipe) body: CreateMenuItemDto) {
    return this.prisma.menuItem.create({ data: body as unknown as Prisma.MenuItemUncheckedCreateInput });
  }

  @Put(":id")
  @Permissions(PERMISSIONS.menu.manage)
  update(@Param("id") id: string, @Body(updateItemPipe) body: UpdateMenuItemDto) {
    return this.prisma.menuItem.update({
      where: { id },
      data: body as unknown as Prisma.MenuItemUncheckedUpdateInput,
    });
  }

  @Delete(":id")
  @Permissions(PERMISSIONS.menu.manage)
  remove(@Param("id") id: string) {
    return this.prisma.menuItem.update({ where: { id }, data: { deletedAt: new Date() } });
  }

  @Post(":id/variants")
  @Permissions(PERMISSIONS.menu.manage)
  createVariant(@Param("id") id: string, @Body() body: BodyValues) {
    return this.prisma.menuVariant.create({
      data: { ...(body as unknown as Prisma.MenuVariantUncheckedCreateInput), menuItemId: id },
    });
  }

  @Put("variants/:vid")
  @ApiOperation({ summary: "Update a menu item variant" })
  @Permissions(PERMISSIONS.menu.manage)
  updateVariant(@Param("vid") vid: string, @Body() body: BodyValues) {
    return this.prisma.menuVariant.update({
      where: { id: vid },
      data: body as unknown as Prisma.MenuVariantUncheckedUpdateInput,
    });
  }

  @Delete("variants/:vid")
  @ApiOperation({ summary: "Delete a menu item variant" })
  @Permissions(PERMISSIONS.menu.manage)
  removeVariant(@Param("vid") vid: string) {
    return this.prisma.menuVariant.delete({ where: { id: vid } });
  }

  @Post(":id/addon-groups/:gid")
  @Permissions(PERMISSIONS.menu.manage)
  attachAddonGroup(@Param("id") id: string, @Param("gid") gid: string) {
    return this.prisma.menuItemAddonGroup.create({ data: { menuItemId: id, addonGroupId: gid } });
  }

  @Delete(":id/addon-groups/:gid")
  @ApiOperation({ summary: "Detach an add-on group from a menu item" })
  @Permissions(PERMISSIONS.menu.manage)
  detachAddonGroup(@Param("id") id: string, @Param("gid") gid: string) {
    return this.prisma.menuItemAddonGroup.delete({
      where: { menuItemId_addonGroupId: { menuItemId: id, addonGroupId: gid } },
    });
  }
}
