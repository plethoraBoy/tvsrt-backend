import { Module } from "@nestjs/common";
import { KitchenController } from "./kitchen.controller";
import { AuditModule } from "../audit/audit.module";

@Module({ imports: [AuditModule], controllers: [KitchenController] })
export class KitchenModule {}
