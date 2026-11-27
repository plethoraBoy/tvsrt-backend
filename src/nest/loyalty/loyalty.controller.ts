import { Body, Controller, Get, Inject, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { LoyaltyService } from "./loyalty.service";

@ApiTags("loyalty")
@ApiBearerAuth()
@Controller("loyalty")
export class LoyaltyController {
  constructor(@Inject(LoyaltyService) private readonly loyalty: LoyaltyService) {}

  @Get("config")
  @ApiOperation({ summary: "Get the singleton loyalty program configuration" })
  @Permissions(PERMISSIONS.loyalty.view)
  getConfig() {
    return this.loyalty.get();
  }

  @Put("config")
  @ApiOperation({ summary: "Create or update the singleton loyalty program configuration" })
  @Permissions(PERMISSIONS.loyalty.configure)
  updateConfig(@Body() body: Record<string, unknown>) {
    return this.loyalty.update(body);
  }
}
