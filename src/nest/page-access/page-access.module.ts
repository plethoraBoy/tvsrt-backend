import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { PrismaModule } from "../prisma/prisma.module";
import { PageAccessController } from "./page-access.controller";
import { PageAccessService } from "./page-access.service";

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [PageAccessController],
  providers: [PageAccessService],
})
export class PageAccessModule {}
