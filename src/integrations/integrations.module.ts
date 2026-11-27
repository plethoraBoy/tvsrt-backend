import { Module } from "@nestjs/common";
import { AuditModule } from "../nest/audit/audit.module.js";
import { resolveIntegrationConfig } from "../config/integrations.js";
import { IntegrationConnectionsService } from "./integration-connections.service.js";
import { IntegrationsController } from "./integrations.controller.js";
import { INTEGRATION_CONFIG, IntegrationsService } from "./integrations.service.js";

@Module({
  imports: [AuditModule],
  controllers: [IntegrationsController],
  providers: [
    {
      provide: INTEGRATION_CONFIG,
      useFactory: () => resolveIntegrationConfig(),
    },
    IntegrationsService,
    IntegrationConnectionsService,
  ],
  exports: [IntegrationsService, IntegrationConnectionsService],
})
export class IntegrationsModule {}
