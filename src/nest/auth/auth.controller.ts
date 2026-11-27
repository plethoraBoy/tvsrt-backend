import { BadRequestException, Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Req, ValidationPipe } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthService } from "./auth.service";
import { ConfirmPasswordResetDto, LoginDto, RefreshDto, RequestPasswordResetDto } from "./dto/auth.dto";
import { PinLoginDto } from "./dto/pin-login.dto";
import { Public } from "../common/decorators/public.decorator";
import { CurrentUser, type AuthenticatedUser } from "../common/decorators/current-user.decorator";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Public()
  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Issue access + rotating refresh token using email or username" })
  login(@Body(new ValidationPipe({ whitelist: true, expectedType: LoginDto })) body: LoginDto, @Req() request: Request) {
    const identifier =
      typeof body.identifier === "string"
        ? body.identifier.trim()
        : typeof body.email === "string"
          ? body.email.trim()
          : "";
    if (!identifier || typeof body.password !== "string") {
      throw new BadRequestException("validation.identifier.required");
    }
    return this.auth.login(identifier, body.password, this.context(request));
  }

  @Public()
  @Post("pin-login")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Issue the normal token pair using a staff id/username and a short PIN" })
  pinLogin(@Body(new ValidationPipe({ whitelist: true, expectedType: PinLoginDto })) body: PinLoginDto, @Req() request: Request) {
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const username = typeof body.username === "string" ? body.username.trim() : "";
    if (!userId && !username) {
      throw new BadRequestException("validation.pinLogin.identifierRequired");
    }
    return this.auth.pinLogin(userId || undefined, username || undefined, body.pin, this.context(request));
  }

  @Public()
  @Post("password-reset/request")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Email a one-time code to a staff member's work email" })
  requestPasswordReset(
    @Body(new ValidationPipe({ whitelist: true, expectedType: RequestPasswordResetDto })) body: RequestPasswordResetDto,
    @Req() request: Request,
  ) {
    return this.auth.requestPasswordReset(body.email, this.context(request));
  }

  @Public()
  @Post("password-reset/confirm")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Exchange a one-time code and new password for a completed reset" })
  confirmPasswordReset(
    @Body(new ValidationPipe({ whitelist: true, expectedType: ConfirmPasswordResetDto })) body: ConfirmPasswordResetDto,
    @Req() request: Request,
  ) {
    return this.auth.confirmPasswordReset(body.email, body.otp, body.newPassword, this.context(request));
  }

  @Public()
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Rotate a refresh token (reuse revokes the token family)" })
  refresh(@Body(new ValidationPipe({ whitelist: true, expectedType: RefreshDto })) body: RefreshDto, @Req() request: Request) {
    return this.auth.refresh(body.refreshToken, this.context(request));
  }

  @Public()
  @Post("logout")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Revoke the whole refresh-token family" })
  logout(@Body(new ValidationPipe({ whitelist: true, expectedType: RefreshDto })) body: RefreshDto, @Req() request: Request) {
    return this.auth.logout(body.refreshToken, this.context(request));
  }

  @Get("me")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Current authenticated user" })
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.me(user);
  }

  private context(request: Request) {
    return { ip: request.ip, userAgent: request.headers["user-agent"] };
  }
}
