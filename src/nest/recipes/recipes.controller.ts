import { Body, Controller, Delete, Get, Inject, Param, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Permissions } from "../common/decorators/permissions.decorator";
import { PERMISSIONS } from "../common/permissions";
import { RecipesService } from "./recipes.service";

@ApiTags("recipes")
@ApiBearerAuth()
@Controller("recipes")
export class RecipesController {
  constructor(@Inject(RecipesService) private readonly recipes: RecipesService) {}

  @Get()
  @ApiOperation({ summary: "List recipes with their estimated ingredient cost" })
  @Permissions(PERMISSIONS.recipes.view)
  list() {
    return this.recipes.list();
  }

  @Get(":id")
  @ApiOperation({ summary: "Get one recipe with its estimated ingredient cost" })
  @Permissions(PERMISSIONS.recipes.view)
  get(@Param("id") id: string) {
    return this.recipes.get(id);
  }

  @Post()
  @ApiOperation({ summary: "Create a recipe for a menu item" })
  @Permissions(PERMISSIONS.recipes.manage)
  create(@Body() body: Record<string, unknown>) {
    return this.recipes.create(body);
  }

  @Put(":id")
  @ApiOperation({ summary: "Update a recipe and replace its ingredient lines" })
  @Permissions(PERMISSIONS.recipes.manage)
  update(@Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.recipes.update(id, body);
  }

  @Delete(":id")
  @ApiOperation({ summary: "Delete a recipe" })
  @Permissions(PERMISSIONS.recipes.manage)
  remove(@Param("id") id: string) {
    return this.recipes.remove(id);
  }
}
