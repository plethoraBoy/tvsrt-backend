import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, type Recipe } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  estimatedRecipeCost,
  parseRecipeInput,
  parseRecipeUpdate,
  type RecipeInput,
  type RecipeItemInput,
} from "./recipe-values";

const RECIPE_INCLUDE = { items: { include: { ingredient: true } } } as const;
type RecipeWithItems = Prisma.RecipeGetPayload<{ include: typeof RECIPE_INCLUDE }>;

@Injectable()
export class RecipesService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private toRecord(recipe: RecipeWithItems) {
    return { ...recipe, estimatedCost: estimatedRecipeCost(recipe.items) };
  }

  private async assertMenuItem(menuItemId: string): Promise<void> {
    const item = await this.prisma.menuItem.findFirst({
      where: { id: menuItemId, deletedAt: null },
      select: { id: true },
    });
    if (!item) throw new BadRequestException("Menu item not found");
  }

  private async assertIngredients(items: RecipeItemInput[]): Promise<void> {
    const ids = [...new Set(items.map((item) => item.ingredientId))];
    const found = await this.prisma.ingredient.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    if (found.length !== ids.length) throw new BadRequestException("Unknown ingredient in recipe");
  }

  async list() {
    const recipes = await this.prisma.recipe.findMany({
      include: RECIPE_INCLUDE,
      orderBy: { id: "asc" },
    });
    return recipes.map((recipe) => this.toRecord(recipe));
  }

  async get(id: string) {
    const recipe = await this.prisma.recipe.findUnique({ where: { id }, include: RECIPE_INCLUDE });
    if (!recipe) throw new NotFoundException(`Recipe ${id} not found`);
    return this.toRecord(recipe);
  }

  async create(body: Record<string, unknown>) {
    const input: RecipeInput = parseRecipeInput(body);
    await this.assertMenuItem(input.menuItemId);
    await this.assertIngredients(input.items);

    const recipe = await this.prisma.recipe.create({
      data: {
        menuItemId: input.menuItemId,
        name: input.name,
        items: {
          create: input.items.map((item) => ({
            ingredientId: item.ingredientId,
            quantity: item.quantity,
            unit: item.unit,
          })),
        },
      },
      include: RECIPE_INCLUDE,
    });
    return this.toRecord(recipe);
  }

  async update(id: string, body: Record<string, unknown>) {
    const existing = await this.prisma.recipe.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException(`Recipe ${id} not found`);

    const patch = parseRecipeUpdate(body);
    if (patch.menuItemId) await this.assertMenuItem(patch.menuItemId);
    if (patch.items) await this.assertIngredients(patch.items);

    const recipe = await this.prisma.$transaction(async (tx) => {
      const data: Prisma.RecipeUpdateInput = {};
      if (patch.menuItemId) data.menuItem = { connect: { id: patch.menuItemId } };
      if (patch.name !== undefined) data.name = patch.name;
      await tx.recipe.update({ where: { id }, data });

      if (patch.items) {
        await tx.recipeItem.deleteMany({ where: { recipeId: id } });
        for (const item of patch.items) {
          await tx.recipeItem.create({
            data: {
              recipeId: id,
              ingredientId: item.ingredientId,
              quantity: item.quantity,
              unit: item.unit,
            },
          });
        }
      }
      return tx.recipe.findUniqueOrThrow({ where: { id }, include: RECIPE_INCLUDE });
    });
    return this.toRecord(recipe);
  }

  async remove(id: string): Promise<{ deleted: boolean }> {
    const recipe: Pick<Recipe, "id"> | null = await this.prisma.recipe.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!recipe) throw new NotFoundException(`Recipe ${id} not found`);
    await this.prisma.recipe.delete({ where: { id } });
    return { deleted: true };
  }
}
