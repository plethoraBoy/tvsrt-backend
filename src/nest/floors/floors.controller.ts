import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma/prisma.service";
import { Permissions } from "../common/decorators/permissions.decorator";
import { RestaurantNetworkOnly } from "../common/decorators/restaurant-network.decorator";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { PERMISSIONS } from "../common/permissions";
import { FloorsService } from "./floors.service";
import { parseInput } from "./floors.validation";
import {
  createTableSchema,
  mergeTablesSchema,
  moveTableToFloorSchema,
  saveLayoutSchema,
  unmergeTablesSchema,
  updatePositionSchema,
} from "./floors.schemas";

@ApiTags("floors-and-tables")
@ApiBearerAuth()
@Controller("floors")
export class FloorsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FloorsService) private readonly floors: FloorsService
  ) {}

  @Get()
  @Permissions(PERMISSIONS.tables.view)
  list(@Query("branchId") branchId?: string) {
    return this.prisma.floor.findMany({
      where: branchId ? { branchId } : {},
      include: { tables: true },
      orderBy: { sortOrder: "asc" },
    });
  }

  @Post()
  @Permissions(PERMISSIONS.tables.manage)
  create(@Body() body: Record<string, unknown>) {
    return this.prisma.floor.create({ data: body as any });
  }

  @Put(":id")
  @Permissions(PERMISSIONS.tables.manage)
  update(@Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.prisma.floor.update({ where: { id }, data: body as any });
  }

  @Delete(":id")
  @Permissions(PERMISSIONS.tables.manage)
  remove(@Param("id") id: string) {
    return this.prisma.floor.delete({ where: { id } });
  }

  @Get(":floorId/tables")
  @Permissions(PERMISSIONS.tables.view)
  tables(@Param("floorId") floorId: string) {
    return this.prisma.diningTable.findMany({ where: { floorId }, orderBy: { number: "asc" } });
  }

  @Get("merge-groups")
  @Permissions(PERMISSIONS.tables.view)
  mergeGroups(@Query("floorId") floorId?: string) {
    return this.floors.listMergeGroups(floorId);
  }

  @Put("tables/layout")
  @Permissions(PERMISSIONS.tables.manage)
  saveLayout(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.floors.saveLayout(parseInput(saveLayoutSchema, body), { userId: user?.id });
  }

  @Post("tables/merge")
  @Permissions(PERMISSIONS.tables.manage)
  @RestaurantNetworkOnly()
  mergeTables(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.floors.mergeTables(parseInput(mergeTablesSchema, body), { userId: user?.id });
  }

  @Post("tables/unmerge")
  @Permissions(PERMISSIONS.tables.manage)
  @RestaurantNetworkOnly()
  unmergeTables(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.floors.unmergeTables(parseInput(unmergeTablesSchema, body), { userId: user?.id });
  }

  @Patch("tables/:id/position")
  @Permissions(PERMISSIONS.tables.manage)
  updatePosition(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.floors.setTablePosition(id, parseInput(updatePositionSchema, body), { userId: user?.id });
  }

  @Patch("tables/:id/floor")
  @Permissions(PERMISSIONS.tables.manage)
  moveToFloor(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.floors.moveTableToFloor(id, parseInput(moveTableToFloorSchema, body), { userId: user?.id });
  }

  @Post("tables")
  @Permissions(PERMISSIONS.tables.manage)
  @RestaurantNetworkOnly()
  createTable(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.floors.createTable(parseInput(createTableSchema, body), { userId: user?.id }, user?.branchId);
  }

  @Put("tables/:id")
  @Permissions(PERMISSIONS.tables.manage)
  @RestaurantNetworkOnly()
  updateTable(@Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.prisma.diningTable.update({ where: { id }, data: body as any });
  }

  @Delete("tables/:id")
  @Permissions(PERMISSIONS.tables.manage)
  removeTable(@Param("id") id: string) {
    return this.prisma.diningTable.delete({ where: { id } });
  }
}
