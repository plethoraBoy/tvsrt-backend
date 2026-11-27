import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma/prisma.service";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";

@ApiTags("reservations")
@ApiBearerAuth()
@Controller("reservations")
export class ReservationsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Permissions(PERMISSIONS.tables.view)
  async list(@Query("branchId") branchId?: string) {
    let where = {};
    if (branchId) {
      const tables = await this.prisma.diningTable.findMany({
        where: { floor: { branchId } },
        select: { id: true },
      });
      where = { tableId: { in: tables.map((table) => table.id) } };
    }
    return this.prisma.reservation.findMany({ where, orderBy: { time: "asc" } });
  }

  @Get(":id")
  @Permissions(PERMISSIONS.tables.view)
  get(@Param("id") id: string) {
    return this.prisma.reservation.findUnique({ where: { id } });
  }

  @Post()
  @Permissions(PERMISSIONS.tables.manage)
  create(@Body() body: Record<string, unknown>) {
    return this.prisma.reservation.create({ data: body as any });
  }

  @Put(":id")
  @Permissions(PERMISSIONS.tables.manage)
  update(@Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.prisma.reservation.update({ where: { id }, data: body as any });
  }

  @Delete(":id")
  @Permissions(PERMISSIONS.tables.manage)
  remove(@Param("id") id: string) {
    return this.prisma.reservation.delete({ where: { id } });
  }
}
