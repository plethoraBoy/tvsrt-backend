import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import {
  CreateMenuCategoryDto,
  CreateMenuItemDto,
  UpdateMenuItemDto,
} from "../src/nest/common/dto/menu.dto.js";

/** Pure DTO test: verifies every legitimate menu field survives whitelisting. */
const pipe = new ValidationPipe({ whitelist: true, transform: true });

describe("Phase 7: menu DTO validation (no DB)", () => {
  it("keeps all writable menu item columns", async () => {
    const body = {
      categoryId: "cat-1",
      name: "Dosa",
      nameTa: "தோசை",
      description: "Crisp",
      descriptionTa: "மொறுமொறு",
      imageUrl: null,
      imageAlt: "Dosa",
      imageCredit: "staff",
      price: "199.00",
      cost: 60,
      isVeg: true,
      isBestseller: false,
      available: true,
      taxRate: "5",
      prepTime: 10,
      station: "MAIN",
      hasVariants: false,
    };
    const result = await pipe.transform(body, { type: "body", metatype: CreateMenuItemDto });
    expect(result).toEqual(body);
  });

  it("accepts partial updates without inventing or stripping fields", async () => {
    const body = { price: 199, station: "MAIN", available: false };
    const result = await pipe.transform(body, { type: "body", metatype: UpdateMenuItemDto });
    expect(result).toEqual(body);
  });

  it("keeps all writable category columns", async () => {
    const body = {
      name: "Snacks",
      nameTa: "தின்பண்டங்கள்",
      parentId: null,
      sortOrder: 2,
      imageUrl: null,
      imageAlt: null,
      imageCredit: null,
      active: true,
    };
    const result = await pipe.transform(body, { type: "body", metatype: CreateMenuCategoryDto });
    expect(result).toEqual(body);
  });

  it("preserves nested Prisma relation writes", async () => {
    const body = {
      categoryId: "cat-1",
      name: "Dosa",
      price: 100,
      variants: { create: [{ name: "Large", priceDelta: 20 }] },
      recipes: { connect: [{ id: "recipe-1" }] },
    };
    const result = await pipe.transform(body, { type: "body", metatype: CreateMenuItemDto });
    expect(result).toEqual(body);
  });

  it("rejects a menu item missing its required fields", async () => {
    await expect(pipe.transform({ name: "Dosa" }, { type: "body", metatype: CreateMenuItemDto })).rejects.toThrow();
  });
});
