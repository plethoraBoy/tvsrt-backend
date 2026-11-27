import { Module } from "@nestjs/common";
import { AuthService } from "./auth.service";
import { AuthController } from "./auth.controller";
import { AuditModule } from "../audit/audit.module";
import { MailModule } from "../mail/mail.module";

@Module({ imports: [AuditModule, MailModule], controllers: [AuthController], providers: [AuthService], exports: [AuthService] })
export class AuthModule {}
