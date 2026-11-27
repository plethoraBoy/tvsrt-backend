import { Body, Controller, Delete, Get, Inject, Param, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { RolesService, type RoleMutation } from "./roles.service";
import { Permissions } from "../common/decorators/permissions.decorator";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { PERMISSIONS } from "../common/permissions";

@ApiTags("roles")
@ApiBearerAuth()
@Controller()
export class RolesController {
  constructor(@Inject(RolesService) private readonly roles: RolesService) {}

  @Get("roles")
  @ApiOperation({ summary: "List roles and their permissions (superadmin only)" })
  @Permissions(PERMISSIONS.roles.view)
  list() {
    return this.roles.listRoles();
  }

  @Get("permissions")
  @ApiOperation({ summary: "List all grantable permissions (superadmin only)" })
  @Permissions(PERMISSIONS.permissions.view)
  permissions() {
    return this.roles.listPermissions();
  }

  @Post("roles")
  @ApiOperation({ summary: "Create a role (superadmin only)" })
  @Permissions(PERMISSIONS.roles.create)
  create(@Body() body: RoleMutation, @CurrentUser() user: AuthenticatedUser) {
    return this.roles.create(body, user?.id);
  }

  @Put("roles/:id")
  @ApiOperation({ summary: "Rename a role (superadmin only)" })
  @Permissions(PERMISSIONS.roles.update)
  update(@Param("id") id: string, @Body() body: RoleMutation, @CurrentUser() user: AuthenticatedUser) {
    return this.roles.update(id, body, user?.id);
  }

  @Put("roles/:id/permissions")
  @ApiOperation({ summary: "Replace a role's permissions (superadmin only)" })
  @Permissions(PERMISSIONS.roles.update)
  setPermissions(
    @Param("id") id: string,
    @Body() body: { permissionKeys?: string[] },
    @CurrentUser() user: AuthenticatedUser
  ) {
    return this.roles.setPermissions(id, body.permissionKeys ?? [], user?.id);
  }

  @Delete("roles/:id")
  @ApiOperation({ summary: "Delete a role (superadmin only)" })
  @Permissions(PERMISSIONS.roles.delete)
  remove(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.roles.remove(id, user?.id);
  }
}
