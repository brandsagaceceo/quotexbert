import {
  ALL_CATEGORIES,
  normalizeCategory,
  SIMPLE_CATEGORIES,
  type SimpleCategory,
} from "@/lib/categories";

export const NEW_TRADE_SUBSCRIPTION_TRIAL_DAYS = 7;

export type TradeSubscriptionPriceCatalog = Partial<
  Record<SimpleCategory, string>
>;

export function resolveTradeSubscriptionCategory(
  value: string,
): SimpleCategory | null {
  const simpleCategory = SIMPLE_CATEGORIES.find(
    (category) => category.toLowerCase() === value.trim().toLowerCase(),
  );
  if (simpleCategory) return simpleCategory;

  const detailedCategory = ALL_CATEGORIES.find(
    (category) => category.id.toLowerCase() === value.trim().toLowerCase(),
  );
  if (!detailedCategory) return null;

  const normalized = normalizeCategory(detailedCategory.id);
  return SIMPLE_CATEGORIES.find((category) => category === normalized) ?? null;
}

export function parseTradeSubscriptionPriceCatalog(
  raw: string | undefined,
): TradeSubscriptionPriceCatalog {
  if (raw === undefined || raw.trim() === "") return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      "CONTRACTOR_TRADE_STRIPE_PRICE_IDS must contain valid JSON.",
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("CONTRACTOR_TRADE_STRIPE_PRICE_IDS must be a JSON object.");
  }

  const catalog: TradeSubscriptionPriceCatalog = {};
  const usedPriceIds = new Set<string>();
  for (const [categoryKey, priceId] of Object.entries(parsed)) {
    const category = resolveTradeSubscriptionCategory(categoryKey);
    if (!category) {
      throw new Error(`Unknown contractor trade category: ${categoryKey}.`);
    }
    if (typeof priceId !== "string" || !/^price_[A-Za-z0-9]+$/.test(priceId)) {
      throw new Error(`Invalid Stripe Price ID configured for ${category}.`);
    }
    if (catalog[category] && catalog[category] !== priceId) {
      throw new Error(
        `Conflicting Stripe Price IDs configured for ${category}.`,
      );
    }
    if (usedPriceIds.has(priceId)) {
      throw new Error("A Stripe Price ID cannot be assigned to multiple trades.");
    }
    usedPriceIds.add(priceId);
    catalog[category] = priceId;
  }

  return catalog;
}

export function getTradeSubscriptionPriceId(
  category: string,
  rawCatalog = process.env.CONTRACTOR_TRADE_STRIPE_PRICE_IDS,
): string | null {
  const resolvedCategory = resolveTradeSubscriptionCategory(category);
  if (!resolvedCategory) return null;
  return (
    parseTradeSubscriptionPriceCatalog(rawCatalog)[resolvedCategory] ?? null
  );
}
