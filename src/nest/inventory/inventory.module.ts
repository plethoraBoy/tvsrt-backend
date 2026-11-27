import { Module } from "@nestjs/common";
import { InventoryController } from "./inventory.controller";
import { ReorderAlertsController } from "./reorder-alerts.controller";
import { ReorderAlertsService } from "./reorder-alerts.service";
import { IngredientBatchesService } from "./batches.service";
import { InventoryStockService } from "./stock.service";

@Module({
  controllers: [InventoryController, ReorderAlertsController],
  providers: [IngredientBatchesService, ReorderAlertsService, InventoryStockService],
})
export class InventoryModule {}
