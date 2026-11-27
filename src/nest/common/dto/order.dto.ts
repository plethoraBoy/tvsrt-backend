import { Type } from "class-transformer";
import { ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, ValidateNested } from "class-validator";
import { IsIntegerLike, IsNumericLike } from "./validators";

/** Legacy clients send Add-on prices as numbers or decimal strings. */
export class OrderAddonDto {
  @IsOptional() @IsString() addonId?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() addonName?: string;
  @IsOptional() @IsNumericLike() price?: string | number;
  @IsOptional() @IsIntegerLike() quantity?: number;
}

export class OrderItemDto {
  @IsString()
  @IsNotEmpty()
  menuItemId!: string;

  @IsIntegerLike()
  quantity!: number;

  @IsOptional() @IsString() variantName?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsNumericLike() discount?: string | number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderAddonDto)
  addons?: OrderAddonDto[];
}

/** Mirrors CreateOrderInput; fields not listed here would be whitelisted away. */
export class CreateOrderDto {
  @IsString()
  @IsNotEmpty()
  branchId!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];

  @IsOptional() @IsString() tableId?: string;
  @IsOptional() @IsString() customerId?: string;
  @IsOptional() @IsString() type?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsNumericLike() discount?: string | number;
  @IsOptional() @IsNumericLike() serviceCharge?: string | number;
  @IsOptional() @IsNumericLike() deliveryCharge?: string | number;
  @IsOptional() @IsBoolean() interState?: boolean;
}

export class UpdateOrderStatusDto {
  @IsIn(["PENDING", "ACCEPTED", "PREPARING", "READY", "SERVED", "COMPLETED", "CANCELLED"])
  status!: string;

  @IsOptional() @IsString() reason?: string;
}
