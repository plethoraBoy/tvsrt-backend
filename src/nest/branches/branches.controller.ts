import { Body, Controller, Delete, Get, Inject, Param, Post, Put } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma/prisma.service";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { parseBody } from "../common/input-validation";
import { branchCreateSchema, branchUpdateSchema } from "../common/write-schemas";

@ApiTags("branches")
@ApiBearerAuth()
@Controller("branches")
export class BranchesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: "List branches" })
  @Permissions(PERMISSIONS.branches.view)
  list() {
    return this.prisma.branch.findMany({
      where: { deletedAt: null },
      include: { floors: { include: { tables: true } }, restaurant: true },
      orderBy: { name: "asc" },
    });
  }

  @Get(":id")
  @Permissions(PERMISSIONS.branches.view)
  get(@Param("id") id: string) {
    return this.prisma.branch.findUnique({
      where: { id },
      include: { floors: { include: { tables: true } }, restaurant: true },
    });
  }

  @Post()
  @Permissions(PERMISSIONS.branches.manage)
  create(@Body() body: unknown) {
    const input = parseBody(branchCreateSchema, body);
    return this.prisma.branch.create({ data: input as Prisma.BranchUncheckedCreateInput });
  }

  @Put(":id")
  @Permissions(PERMISSIONS.branches.manage)
  update(@Param("id") id: string, @Body() body: unknown) {
    const input = parseBody(branchUpdateSchema, body);
    return this.prisma.branch.update({ where: { id }, data: input as Prisma.BranchUncheckedUpdateInput });
  }

  @Delete(":id")
  @Permissions(PERMISSIONS.branches.manage)
  remove(@Param("id") id: string) {
    return this.prisma.branch.update({ where: { id }, data: { deletedAt: new Date() } });
  }
}
