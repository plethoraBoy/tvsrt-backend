import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PrismaService } from "../../prisma/prisma.service";
import { PLAN_FEATURE_KEY } from "../decorators/plan-feature.decorator";
import type { AuthenticatedUser } from "../decorators/current-user.decorator";
import { isSuperAdminRole } from "../permissions";
import { resolveFeatureEntitlement } from "../plan-entitlements";

const ACTIVE_STATUSES = ["ACTIVE", "TRIALING"];

@Injectable()
export class PlanFeatureGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const featureKey = this.reflector.getAllAndOverride<string>(PLAN_FEATURE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!featureKey) return true;

    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user) throw new ForbiddenException("Subscription access requires authentication");
    if (isSuperAdminRole(user.role?.name)) return true;

    const tenantId = user.tenantId;
    if (!tenantId) throw new ForbiddenException("This account is not assigned to a subscription");

    const subscription = await this.prisma.subscription.findFirst({
      where: { tenantId, status: { in: [...ACTIVE_STATUSES] } },
      include: { plan: { include: { features: true } } },
      orderBy: { createdAt: "desc" },
    });
    if (!subscription) throw new ForbiddenException("No active subscription for this restaurant");

    const grant = await this.prisma.featureGrant.findUnique({
      where: { tenantId_featureKey: { tenantId, featureKey } },
    });
    const entitlement = resolveFeatureEntitlement(featureKey, subscription.plan.features, grant ? [grant] : []);
    if (!entitlement.allowed) throw new ForbiddenException(`Plan does not include ${featureKey}`);
    return true;
  }
}
