import { Module, type DynamicModule, type Type } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { isProductionEnvironment } from "../config/runtime.js";
import configuration from "./config/configuration";
import { PrismaModule } from "./prisma/prisma.module";
import { CommonModule } from "./common/common.module";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter";
import { MutationAuditInterceptor } from "./common/interceptors/mutation-audit.interceptor";
import { StructuredLoggingInterceptor } from "./common/interceptors/structured-logging.interceptor";
import { JwtAuthGuard } from "./common/guards/jwt-auth.guard";
import { PermissionsGuard } from "./common/guards/permissions.guard";
import { RestaurantNetworkGuard } from "./common/guards/restaurant-network.guard";
import { PlanFeatureGuard } from "./common/guards/plan-feature.guard";
import { AuditModule } from "./audit/audit.module";
import { AuditWriterModule } from "./audit/audit-writer.module";
import { AuthModule } from "./auth/auth.module";
import { UsersModule } from "./users/users.module";
import { RolesModule } from "./roles/roles.module";
import { PageAccessModule } from "./page-access/page-access.module";
import { BranchesModule } from "./branches/branches.module";
import { MenuModule } from "./menu/menu.module";
import { FloorsModule } from "./floors/floors.module";
import { OrdersModule } from "./orders/orders.module";
import { KitchenModule } from "./kitchen/kitchen.module";
import { PaymentsModule } from "./payments/payments.module";
import { InventoryModule } from "./inventory/inventory.module";
import { CustomersModule } from "./customers/customers.module";
import { ReportsModule } from "./reports/reports.module";
import { ReservationsModule } from "./reservations/reservations.module";
import { RecipesModule } from "./recipes/recipes.module";
import { SettingsModule } from "./settings/settings.module";
import { LoyaltyModule } from "./loyalty/loyalty.module";
import { WasteModule } from "./waste/waste.module";
import { PosDraftsModule } from "./pos-drafts/pos-drafts.module";
import { KitchenStationsModule } from "./kitchen-stations/kitchen-stations.module";
import { IntegrationsModule } from "../integrations/integrations.module";
import { AutomationModule } from "./automation/automation.module";
import { EnterpriseModule } from "./enterprise/enterprise.module";
import { SubscriptionsModule } from "./subscriptions/subscriptions.module";

type NestModule = Type<unknown> | DynamicModule;

/**
 * The global guards and Prisma are needed by every service, so every subset
 * includes them. AuthModule is also included everywhere: it is harmless when a
 * service does not need it, and it guarantees the guards' dependencies exist.
 */
const BASE_MODULES: NestModule[] = [PrismaModule, CommonModule, AuditWriterModule, AuthModule];

const ALL_MODULES: NestModule[] = [
  ...BASE_MODULES,
  AuditModule,
  UsersModule,
  RolesModule,
  PageAccessModule,
  BranchesModule,
  MenuModule,
  FloorsModule,
  OrdersModule,
  KitchenModule,
  PaymentsModule,
  InventoryModule,
  CustomersModule,
  ReportsModule,
  ReservationsModule,
  RecipesModule,
  SettingsModule,
  LoyaltyModule,
  WasteModule,
  PosDraftsModule,
  KitchenStationsModule,
  IntegrationsModule,
  AutomationModule,
  EnterpriseModule,
  SubscriptionsModule,
];

/**
 * API_SERVICE selects which domain modules a deployment exposes. This lets a
 * single build be deployed as several independently scaled Render services:
 *   core      -> /api/auth, /api/users, /api/roles, /api/branches, /api/settings
 *   catalog   -> /api/menu-items, /api/categories, /api/inventory, /api/recipes
 *   orders    -> /api/orders, /api/payments, /api/kitchen, /api/floors
 *   analytics -> /api/reports, /api/customers, /api/enterprise, /api/automation
 * Anything else (including unset) keeps the historical full-surface behaviour.
 */
const SERVICE_MODULES: Record<string, NestModule[]> = {
  all: ALL_MODULES,
  core: [
    ...BASE_MODULES,
    UsersModule,
    RolesModule,
    PageAccessModule,
    BranchesModule,
    SettingsModule,
    SubscriptionsModule,
  ],
  catalog: [
    ...BASE_MODULES,
    MenuModule,
    RecipesModule,
    InventoryModule,
    WasteModule,
  ],
  orders: [
    ...BASE_MODULES,
    OrdersModule,
    KitchenModule,
    PaymentsModule,
    FloorsModule,
    ReservationsModule,
    PosDraftsModule,
    KitchenStationsModule,
  ],
  analytics: [
    ...BASE_MODULES,
    AuditModule,
    CustomersModule,
    LoyaltyModule,
    ReportsModule,
    IntegrationsModule,
    AutomationModule,
    EnterpriseModule,
  ],
};

const requestedService = (process.env.API_SERVICE ?? "all").trim().toLowerCase();
const domainModules = SERVICE_MODULES[requestedService] ?? ALL_MODULES;

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: isProductionEnvironment(),
      load: [configuration],
    }),
    ...domainModules,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: StructuredLoggingInterceptor },
    { provide: APP_INTERCEPTOR, useClass: MutationAuditInterceptor },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: RestaurantNetworkGuard },
    { provide: APP_GUARD, useClass: PlanFeatureGuard },
  ],
})
export class AppModule {}
