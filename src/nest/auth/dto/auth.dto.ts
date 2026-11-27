import { ApiProperty } from "@nestjs/swagger";
import { IsEmail, IsOptional, IsString, Matches, MinLength } from "class-validator";

export class LoginDto {
  @ApiProperty({ required: false, example: "admin", description: "Email address or username" })
  @IsOptional()
  @IsString()
  @MinLength(1)
  identifier?: string;

  @ApiProperty({ required: false, example: "admin@pos.com", description: "Legacy email-only login field" })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiProperty({ example: "password123" })
  @IsString()
  @MinLength(8)
  password!: string;
}

export class RefreshDto {
  @ApiProperty()
  @IsString()
  @MinLength(20)
  refreshToken!: string;
}

export class RequestPasswordResetDto {
  @ApiProperty({ example: "admin@pos.com" })
  @IsEmail()
  email!: string;
}

export class ConfirmPasswordResetDto {
  @ApiProperty({ example: "admin@pos.com" })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: "123456", minLength: 6, maxLength: 6 })
  @Matches(/^\d{6}$/, { message: "validation.otp.invalid" })
  otp!: string;

  @ApiProperty({ example: "new-password-123" })
  @IsString()
  @MinLength(8)
  newPassword!: string;
}
