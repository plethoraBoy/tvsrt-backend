import { Module } from "@nestjs/common";
import { PosDraftsController } from "./pos-drafts.controller";
import { PosDraftsService } from "./pos-drafts.service";

@Module({ controllers: [PosDraftsController], providers: [PosDraftsService], exports: [PosDraftsService] })
export class PosDraftsModule {}
