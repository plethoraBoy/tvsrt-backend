import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { EnterpriseController } from "./enterprise.controller";
import { EnterpriseReportsService } from "./enterprise-reports.service";
import { EnterpriseService } from "./enterprise.service";
import { EnterpriseSystemService } from "./enterprise-system.service";

@Module({
  imports: [AuditModule],
  controllers: [EnterpriseController],
  providers: [EnterpriseService, EnterpriseReportsService, EnterpriseSystemService],
})
export class EnterpriseModule {}
