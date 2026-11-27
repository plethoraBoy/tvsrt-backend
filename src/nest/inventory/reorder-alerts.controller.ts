import { Controller, Get, Inject, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { ReorderAlertsService } from "./reorder-alerts.service";

/** Canonical inventory route; the legacy /ingredients alias lives in InventoryController. */
@ApiTags("inventory")
@ApiBearerAuth()
@Controller("inventory")
export class ReorderAlertsController {
  constructor(@Inject(ReorderAlertsService) private readonly alerts: ReorderAlertsService) {}

  @Get("reorder/alerts")
  @ApiOperation({ summary: "List ingredients at or below their reorder point" })
  @Permissions(PERMISSIONS.inventory.view)
  list(@Query("branchId") branchId?: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.alerts.list(user, branchId);
  }
}
