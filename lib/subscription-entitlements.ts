import { TIER_PRICING } from "@/lib/subscription-plans";
import { parseSubscriptionMetadataCategories } from "@/lib/subscription-categories";

export type SubscriptionTier = keyof typeof TIER_PRICING;

export function isSubscriptionTier(value: unknown): value is SubscriptionTier {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(TIER_PRICING, value)
  );
}

export function isSubscriptionPaymentVerified(
  paymentStatus: unknown,
  subscriptionStatus: unknown,
): boolean {
  // New contractor subscriptions must be paid and active. "trialing" records
  // remain supported for existing contractual entitlements elsewhere, but no
  // new checkout may activate a trial.
  return subscriptionStatus === "active" && paymentStatus === "paid";
}

export function getSubscriptionEntitlements(
  tier: unknown,
  rawCategories: unknown,
): { tier: SubscriptionTier; categories: string[] } | null {
  if (!isSubscriptionTier(tier)) return null;

  const categories = parseSubscriptionMetadataCategories(rawCategories);
  if (
    categories.length === 0 ||
    categories.length > TIER_PRICING[tier].categories
  ) {
    return null;
  }

  return { tier, categories };
}
