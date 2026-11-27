import { Module } from "@nestjs/common";
import { FloorsController } from "./floors.controller";
import { FloorsService } from "./floors.service";
import { AuditModule } from "../audit/audit.module";

@Module({
  imports: [AuditModule],
  controllers: [FloorsController],
  providers: [FloorsService],
  exports: [FloorsService],
})
export class FloorsModule {}
