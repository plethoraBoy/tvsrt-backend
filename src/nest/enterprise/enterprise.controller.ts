import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";
import { parseBody } from "../common/input-validation";
import { enterpriseContext, requireDescriptor } from "./enterprise.context";
import { EnterpriseReportsService } from "./enterprise-reports.service";
import {
  enterpriseCreateSchemaFor,
  enterpriseListQuerySchema,
  enterpriseReportQuerySchema,
  enterpriseRestoreSchema,
  enterpriseUpdateSchemaFor,
} from "./enterprise.schemas";
import { EnterpriseService } from "./enterprise.service";
import { EnterpriseSystemService } from "./enterprise-system.service";

@ApiTags("enterprise")
@ApiBearerAuth()
@Controller("enterprise")
export class EnterpriseController {
  constructor(
    @Inject(EnterpriseService) private readonly service: EnterpriseService,
    @Inject(EnterpriseReportsService) private readonly reports: EnterpriseReportsService,
    @Inject(EnterpriseSystemService) private readonly systemService: EnterpriseSystemService
  ) {}

  @Get("descriptors")
  descriptors(@Req() req: Request, @CurrentUser() user?: AuthenticatedUser) {
    return this.service.describeAll(enterpriseContext(req, user));
  }

  @Get("descriptors/:key")
  descriptor(@Param("key") key: string, @Req() req: Request, @CurrentUser() user?: AuthenticatedUser) {
    return this.service.describe(key, enterpriseContext(req, user));
  }

  @Get("resources/:key")
  list(@Param("key") key: string, @Query() query: unknown, @Req() req: Request, @CurrentUser() user?: AuthenticatedUser) {
    const descriptor = requireDescriptor(key, "resource");
    return this.service.list(
      enterpriseContext(req, user, query),
      key,
      parseBody(enterpriseListQuerySchema, query)
    );
  }

  @Post("resources/:key")
  create(@Param("key") key: string, @Body() body: unknown, @Req() req: Request, @CurrentUser() user?: AuthenticatedUser) {
    const descriptor = requireDescriptor(key, "resource");
    return this.service.create(
      enterpriseContext(req, user, body),
      key,
      parseBody(enterpriseCreateSchemaFor(descriptor), body)
    );
  }

  @Get("resources/:key/:id")
  get(@Param("key") key: string, @Param("id") id: string, @Req() req: Request, @CurrentUser() user?: AuthenticatedUser) {
    return this.service.get(enterpriseContext(req, user), key, id);
  }

  @Patch("resources/:key/:id")
  update(
    @Param("key") key: string,
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() req: Request,
    @CurrentUser() user?: AuthenticatedUser
  ) {
    const descriptor = requireDescriptor(key, "resource");
    return this.service.update(
      enterpriseContext(req, user, body),
      key,
      id,
      parseBody(enterpriseUpdateSchemaFor(descriptor), body)
    );
  }

  @Delete("resources/:key/:id")
  archive(@Param("key") key: string, @Param("id") id: string, @Req() req: Request, @CurrentUser() user?: AuthenticatedUser) {
    return this.service.archive(enterpriseContext(req, user), key, id);
  }

  @Post("resources/:key/:id/restore")
  @HttpCode(200)
  restore(
    @Param("key") key: string,
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() req: Request,
    @CurrentUser() user?: AuthenticatedUser
  ) {
    const input = parseBody(enterpriseRestoreSchema, body);
    return this.service.restore(enterpriseContext(req, user, body), key, id, input.reason ?? null);
  }

  @Get("reports/:key")
  report(@Param("key") key: string, @Query() query: unknown, @Req() req: Request, @CurrentUser() user?: AuthenticatedUser) {
    return this.reports.generate(
      enterpriseContext(req, user, query),
      key,
      parseBody(enterpriseReportQuerySchema, query)
    );
  }

  @Get("system/:key")
  system(@Param("key") key: string, @Req() req: Request, @CurrentUser() user?: AuthenticatedUser) {
    return this.systemService.generate(enterpriseContext(req, user), key);
  }
}
