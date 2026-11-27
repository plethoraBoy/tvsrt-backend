/** Pure plan entitlement resolution. DENY overrides ALLOW; unknown keys are denied. */

export interface PlanFeatureRow {
  featureKey: string;
  limitValue: number | null;
}

export interface TenantFeatureGrant {
  featureKey: string;
  effect: string;
  limitValue: number | null;
}

export interface Entitlement {
  allowed: boolean;
  limitValue: number | null;
}

export function resolveFeatureEntitlement(
  featureKey: string,
  planFeatures: readonly PlanFeatureRow[],
  grants: readonly TenantFeatureGrant[] = [],
): Entitlement {
  const override = grants.find((grant) => grant.featureKey === featureKey);
  if (override?.effect?.toUpperCase() === "DENY") return { allowed: false, limitValue: null };

  const fromPlan = planFeatures.find((feature) => feature.featureKey === featureKey);
  if (override?.effect?.toUpperCase() === "ALLOW") {
    return { allowed: true, limitValue: override.limitValue ?? fromPlan?.limitValue ?? null };
  }
  if (!fromPlan) return { allowed: false, limitValue: null };
  return { allowed: true, limitValue: fromPlan.limitValue };
}
