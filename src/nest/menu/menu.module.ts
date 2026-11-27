import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { CategoriesController, MenuItemsController } from "./menu.controller";
import { MenuCsvController } from "./csv.controller";
import {
  BranchMenuPricesController,
  MenuCategoryImageController,
  MenuItemImageController,
  MenuSchedulesController,
} from "./menu-extensions.controller";
import { ReadCacheService } from "../common/cache.service";
import { MenuCacheInvalidationInterceptor } from "./cache-invalidation.interceptor";

@Module({
  controllers: [
    CategoriesController,
    MenuItemsController,
    MenuSchedulesController,
    BranchMenuPricesController,
    MenuItemImageController,
    MenuCategoryImageController,
    MenuCsvController,
  ],
  // RedisService is global (CommonModule). APP_INTERCEPTOR is DI-resolved in
  // this module, so the interceptor sees the same ReadCacheService instance as
  // the controllers; the interceptor itself filters by menu path.
  providers: [ReadCacheService, { provide: APP_INTERCEPTOR, useClass: MenuCacheInvalidationInterceptor }],
})
export class MenuModule {}
