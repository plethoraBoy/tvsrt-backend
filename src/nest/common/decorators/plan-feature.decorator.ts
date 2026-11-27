import { SetMetadata } from "@nestjs/common";

export const PLAN_FEATURE_KEY = "plan_feature";

/** Requires an active subscription whose plan entitles this feature. */
export const RequiresPlanFeature = (featureKey: string) => SetMetadata(PLAN_FEATURE_KEY, featureKey);
