import { ApiProperty } from "@nestjs/swagger";
import { IsOptional, IsString, Matches } from "class-validator";

/** Mobile PIN login: exactly one identifier plus a 4-8 digit PIN. */
export class PinLoginDto {
  @ApiProperty({ required: false, example: "usr-123", description: "Exact staff user id" })
  @IsOptional()
  @IsString()
  userId?: string;

  @ApiProperty({ required: false, example: "cashier", description: "Lowercase login handle" })
  @IsOptional()
  @IsString()
  username?: string;

  @ApiProperty({ example: "1234", minLength: 4, maxLength: 8 })
  @Matches(/^\d{4,8}$/, { message: "validation.pin.invalid" })
  pin!: string;
}
