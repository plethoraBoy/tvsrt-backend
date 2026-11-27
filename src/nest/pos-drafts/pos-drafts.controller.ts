import { Body, Controller, Delete, Get, Inject, Param, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { PosDraftsService } from "./pos-drafts.service";

@ApiTags("pos-drafts")
@ApiBearerAuth()
@Controller("pos-drafts")
export class PosDraftsController {
  constructor(@Inject(PosDraftsService) private readonly drafts: PosDraftsService) {}

  @Get()
  @ApiOperation({ summary: "List POS drafts visible to the current user" })
  @Permissions(PERMISSIONS.drafts.sync)
  list(@CurrentUser() user?: AuthenticatedUser) {
    return this.drafts.list(user);
  }

  @Put(":key")
  @ApiOperation({ summary: "Create or replace a POS draft for the current user" })
  @Permissions(PERMISSIONS.drafts.sync)
  upsert(@Param("key") key: string, @Body() body: Record<string, unknown>, @CurrentUser() user?: AuthenticatedUser) {
    return this.drafts.upsert(key, body, user);
  }

  @Delete(":key")
  @ApiOperation({ summary: "Delete a visible POS draft" })
  @Permissions(PERMISSIONS.drafts.sync)
  remove(@Param("key") key: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.drafts.remove(key, user);
  }
}
