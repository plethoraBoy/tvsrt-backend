import { Controller, Get, Inject, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma/prisma.service";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";

/** Clamp an untrusted `take` query to a finite, positive, bounded integer. */
function parseTake(raw?: string): number {
  const value = Number(raw ?? 100);
  if (!Number.isFinite(value)) return 100;
  return Math.min(Math.max(Math.trunc(value), 1), 500);
}

@ApiTags("audit")
@Controller("audit")
export class AuditController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: "List audit history" })
  @Permissions(PERMISSIONS.audit.view)
  list(@Query("entity") entity?: string, @Query("entityId") entityId?: string, @Query("take") take?: string) {
    return this.prisma.auditLog.findMany({
      where: {
        ...(entity ? { entity } : {}),
        ...(entityId ? { entityId } : {}),
      },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "desc" },
      take: parseTake(take),
    });
  }
}
