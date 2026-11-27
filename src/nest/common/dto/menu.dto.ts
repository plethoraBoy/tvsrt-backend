import { IsBoolean, IsDateString, IsNotEmpty, IsObject, IsOptional, IsString } from "class-validator";
import { IsIntegerLike, IsNumericLike } from "./validators";

/**
 * Every writable scalar column of MenuCategory is enumerated here. The global
 * ValidationPipe whitelists class-typed bodies, so any field omitted from this
 * class would be silently stripped from otherwise valid legacy payloads.
 */
export class CreateMenuCategoryDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional() @IsString() nameTa?: string;
  @IsOptional() @IsString() parentId?: string;
  @IsOptional() @IsIntegerLike() sortOrder?: number;
  @IsOptional() @IsString() imageUrl?: string;
  @IsOptional() @IsString() imageAlt?: string;
  @IsOptional() @IsString() imageCredit?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsString() id?: string;
  @IsOptional() @IsDateString() createdAt?: string;
  @IsOptional() @IsDateString() updatedAt?: string;
  @IsOptional() @IsDateString() deletedAt?: string;
  // Nested Prisma relation writes were accepted before DTOs existed.
  @IsOptional() @IsObject() parent?: unknown;
  @IsOptional() @IsObject() children?: unknown;
  @IsOptional() @IsObject() items?: unknown;
}

export class UpdateMenuCategoryDto {
  @IsOptional() @IsString() @IsNotEmpty() name?: string;
  @IsOptional() @IsString() nameTa?: string;
  @IsOptional() @IsString() parentId?: string;
  @IsOptional() @IsIntegerLike() sortOrder?: number;
  @IsOptional() @IsString() imageUrl?: string;
  @IsOptional() @IsString() imageAlt?: string;
  @IsOptional() @IsString() imageCredit?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsString() id?: string;
  @IsOptional() @IsDateString() createdAt?: string;
  @IsOptional() @IsDateString() updatedAt?: string;
  @IsOptional() @IsDateString() deletedAt?: string;
  @IsOptional() @IsObject() parent?: unknown;
  @IsOptional() @IsObject() children?: unknown;
  @IsOptional() @IsObject() items?: unknown;
}

/** Every writable scalar column of MenuItem is enumerated here. */
export class CreateMenuItemDto {
  @IsString()
  @IsNotEmpty()
  categoryId!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsNumericLike()
  price!: string | number;

  @IsOptional() @IsString() nameTa?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() descriptionTa?: string;
  @IsOptional() @IsString() imageUrl?: string;
  @IsOptional() @IsString() imageAlt?: string;
  @IsOptional() @IsString() imageCredit?: string;
  @IsOptional() @IsNumericLike() cost?: string | number;
  @IsOptional() @IsBoolean() isVeg?: boolean;
  @IsOptional() @IsBoolean() isBestseller?: boolean;
  @IsOptional() @IsBoolean() available?: boolean;
  @IsOptional() @IsNumericLike() taxRate?: string | number;
  @IsOptional() @IsIntegerLike() prepTime?: number;
  @IsOptional() @IsString() station?: string;
  @IsOptional() @IsBoolean() hasVariants?: boolean;
  @IsOptional() @IsString() id?: string;
  @IsOptional() @IsDateString() createdAt?: string;
  @IsOptional() @IsDateString() updatedAt?: string;
  @IsOptional() @IsDateString() deletedAt?: string;
  // Nested Prisma relation writes (connect/create) were accepted before DTOs.
  @IsOptional() @IsObject() category?: unknown;
  @IsOptional() @IsObject() variants?: unknown;
  @IsOptional() @IsObject() addonGroups?: unknown;
  @IsOptional() @IsObject() schedules?: unknown;
  @IsOptional() @IsObject() branchPrices?: unknown;
  @IsOptional() @IsObject() recipes?: unknown;
  @IsOptional() @IsObject() orderItems?: unknown;
}

export class UpdateMenuItemDto {
  @IsOptional() @IsString() @IsNotEmpty() categoryId?: string;
  @IsOptional() @IsString() @IsNotEmpty() name?: string;
  @IsOptional() @IsNumericLike() price?: string | number;
  @IsOptional() @IsString() nameTa?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() descriptionTa?: string;
  @IsOptional() @IsString() imageUrl?: string;
  @IsOptional() @IsString() imageAlt?: string;
  @IsOptional() @IsString() imageCredit?: string;
  @IsOptional() @IsNumericLike() cost?: string | number;
  @IsOptional() @IsBoolean() isVeg?: boolean;
  @IsOptional() @IsBoolean() isBestseller?: boolean;
  @IsOptional() @IsBoolean() available?: boolean;
  @IsOptional() @IsNumericLike() taxRate?: string | number;
  @IsOptional() @IsIntegerLike() prepTime?: number;
  @IsOptional() @IsString() station?: string;
  @IsOptional() @IsBoolean() hasVariants?: boolean;
  @IsOptional() @IsString() id?: string;
  @IsOptional() @IsDateString() createdAt?: string;
  @IsOptional() @IsDateString() updatedAt?: string;
  @IsOptional() @IsDateString() deletedAt?: string;
  @IsOptional() @IsObject() category?: unknown;
  @IsOptional() @IsObject() variants?: unknown;
  @IsOptional() @IsObject() addonGroups?: unknown;
  @IsOptional() @IsObject() schedules?: unknown;
  @IsOptional() @IsObject() branchPrices?: unknown;
  @IsOptional() @IsObject() recipes?: unknown;
  @IsOptional() @IsObject() orderItems?: unknown;
}
