import { Body, Controller, Delete, Get, Inject, Param, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { Permissions } from "../common/decorators/permissions.decorator";
import { parseBody } from "../common/input-validation";
import { PERMISSIONS } from "../common/permissions";
import { PageAccessService } from "./page-access.service";
import {
  pageAccessCopySchema,
  pageAccessResetSchema,
  pageAccessUpsertSchema,
} from "./page-access.schemas";

@ApiTags("page-access")
@ApiBearerAuth()
@Controller("page-access")
export class PageAccessController {
  constructor(@Inject(PageAccessService) private readonly service: PageAccessService) {}

  @Get()
  @ApiOperation({ summary: "Permission matrix, pages and assignable subjects (superadmin only)" })
  @Permissions(PERMISSIONS.roles.view)
  matrix() {
    return this.service.matrix();
  }

  @Put()
  @ApiOperation({ summary: "Grant or update page permissions (superadmin only)" })
  @Permissions(PERMISSIONS.roles.update)
  upsert(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.upsert(parseBody(pageAccessUpsertSchema, body), user?.id);
  }

  @Delete(":id")
  @ApiOperation({ summary: "Remove page access (superadmin only)" })
  @Permissions(PERMISSIONS.roles.delete)
  remove(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.remove(id, user?.id);
  }

  @Post("reset")
  @ApiOperation({ summary: "Reset a subject's page permissions (superadmin only)" })
  @Permissions(PERMISSIONS.roles.delete)
  reset(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.reset(parseBody(pageAccessResetSchema, body), user?.id);
  }

  @Post("copy")
  @ApiOperation({ summary: "Copy permissions from another user/group (superadmin only)" })
  @Permissions(PERMISSIONS.roles.update)
  copy(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.copy(parseBody(pageAccessCopySchema, body), user?.id);
  }
}
