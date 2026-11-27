import { Module } from "@nestjs/common";
import { AuditService } from "./audit.service";

/**
 * Audit writer without AuditController. Adding it to every API-service subset
 * lets global interceptors record mutations without exposing /api/audit on
 * services that did not own that endpoint before.
 */
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditWriterModule {}
