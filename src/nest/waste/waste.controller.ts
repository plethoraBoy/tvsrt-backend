import { Body, Controller, Get, Inject, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { WasteService } from "./waste.service";
import { parseWasteQuery } from "./waste-values";

@ApiTags("waste")
@ApiBearerAuth()
@Controller("waste")
export class WasteController {
  constructor(@Inject(WasteService) private readonly waste: WasteService) {}

  @Get()
  @ApiOperation({ summary: "List wastage records with optional branch and date filters" })
  @Permissions(PERMISSIONS.waste.view)
  list(@Query() query: Record<string, unknown>, @CurrentUser() user?: AuthenticatedUser) {
    return this.waste.list(parseWasteQuery(query), user);
  }

  @Post()
  @ApiOperation({ summary: "Record wastage and decrement aggregate/batch stock" })
  @Permissions(PERMISSIONS.waste.create)
  create(@Body() body: Record<string, unknown>, @CurrentUser() user?: AuthenticatedUser) {
    return this.waste.create(body, user);
  }
}
