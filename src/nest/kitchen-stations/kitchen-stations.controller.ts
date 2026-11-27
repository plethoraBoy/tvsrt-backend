import { Body, Controller, Get, Inject, Param, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { KitchenStationsService } from "./kitchen-stations.service";

@ApiTags("kitchen-stations")
@ApiBearerAuth()
@Controller("kitchen/stations")
export class KitchenStationsController {
  constructor(@Inject(KitchenStationsService) private readonly stations: KitchenStationsService) {}

  @Get()
  @ApiOperation({ summary: "List configured kitchen stations" })
  @Permissions(PERMISSIONS.stations.view)
  list(@Query("activeOnly") activeOnly?: string) {
    return this.stations.list(activeOnly === "true" || activeOnly === "1");
  }

  @Post()
  @ApiOperation({ summary: "Create a kitchen station" })
  @Permissions(PERMISSIONS.stations.manage)
  create(@Body() body: Record<string, unknown>) {
    return this.stations.create(body);
  }

  @Put(":id")
  @ApiOperation({ summary: "Update a kitchen station" })
  @Permissions(PERMISSIONS.stations.manage)
  update(@Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.stations.update(id, body);
  }
}
