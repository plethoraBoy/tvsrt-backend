import { BadRequestException, Body, Controller, Delete, Get, Inject, Param, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { parseBody } from "../common/input-validation";
import {
  settingUpsertSchema,
  themeConfigSelectorSchema,
  themeConfigWriteSchema,
} from "../common/write-schemas";
import { SettingsService } from "./settings.service";

@ApiTags("settings")
@ApiBearerAuth()
@Controller("settings")
export class SettingsController {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  /**
   * Scoped theme configuration routes are declared BEFORE `@Put(":key")` so
   * the literal `theme-config` segment is never swallowed by the generic
   * settings upsert route.
   */
  @Get("theme-config")
  @ApiOperation({ summary: "Resolve effective scoped theme config and its source layers" })
  @Permissions(PERMISSIONS.settings.view)
  themeConfig(@Query() query: unknown) {
    const input = parseBody(themeConfigSelectorSchema, query ?? {});
    return this.settings.getThemeConfig(input);
  }

  @Put("theme-config")
  @ApiOperation({ summary: "Write one scoped theme config layer (no cross-scope merge)" })
  @Permissions(PERMISSIONS.settings.manage)
  writeThemeConfig(@Body() body: unknown) {
    const input = parseBody(themeConfigWriteSchema, body);
    return this.settings.writeThemeConfig(input, input.value, input.expectedVersion);
  }

  @Delete("theme-config")
  @ApiOperation({ summary: "Reset/remove one scoped theme config layer" })
  @Permissions(PERMISSIONS.settings.manage)
  resetThemeConfig(@Query() query: unknown) {
    const input = parseBody(themeConfigSelectorSchema, query ?? {});
    return this.settings.resetThemeConfig(input);
  }

  @Get()
  @ApiOperation({ summary: "List settings, or filter to a single key" })
  @Permissions(PERMISSIONS.settings.view)
  list(@Query("key") key?: string) {
    return this.settings.list(key);
  }

  @Put(":key")
  @ApiOperation({ summary: "Create or replace a JSON setting value" })
  @Permissions(PERMISSIONS.settings.manage)
  upsert(@Param("key") key: string, @Body() body: unknown) {
    if (!body || typeof body !== "object" || !("value" in body)) throw new BadRequestException("value is required");
    const input = parseBody(settingUpsertSchema, body);
    return this.settings.upsert(key, input.value);
  }
}
