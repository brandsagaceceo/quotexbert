import {
  ALL_CATEGORIES,
  normalizeCategory,
  SIMPLE_CATEGORIES,
} from "@/lib/categories";
import { isBillingFeatureEnabled } from "@/lib/billing-feature-flags";

export type LeadCreditBucket = "purchased" | "promotional";
export type LeadCreditSpendOrder = "promotional_first" | "purchased_first";

export interface LeadCreditBalances {
  purchased: number;
  promotional: number;
}

export interface LeadCreditDebit {
  purchased: number;
  promotional: number;
}

export interface LeadCreditPricing {
  baseCost: number | null;
  cost: number | null;
  discountPercent: number;
}

interface AgingLeadDiscount {
  ageDays: number;
  discountPercent: number;
}

function parsePositiveInteger(value: string, settingName: string): number {
  if (!/^[1-9]\d*$/.test(value)) {
    throw new Error(`${settingName} must be a positive whole number.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`${settingName} is outside the supported range.`);
  }
  return parsed;
}

function resolveKnownCategory(category: string): string | null {
  const cleaned = category.trim().toLowerCase();
  const simpleCategory = SIMPLE_CATEGORIES.find(
    (candidate) => candidate.toLowerCase() === cleaned,
  );
  if (simpleCategory) return simpleCategory;

  const detailedCategory = ALL_CATEGORIES.find(
    (candidate) => candidate.id.toLowerCase() === cleaned,
  );
  return detailedCategory ? normalizeCategory(detailedCategory.id) : null;
}

export function getLeadCreditSpendOrder(
  raw = process.env.LEAD_CREDIT_SPEND_ORDER,
): LeadCreditSpendOrder | null {
  if (raw === undefined || raw.trim() === "") return null;
  if (raw === "promotional_first" || raw === "purchased_first") return raw;
  throw new Error(
    "LEAD_CREDIT_SPEND_ORDER must be promotional_first or purchased_first.",
  );
}

export function getLeadCreditCost(
  category: string,
  raw = process.env.LEAD_CREDIT_COSTS_JSON,
): number | null {
  if (raw === undefined || raw.trim() === "") return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("LEAD_CREDIT_COSTS_JSON must contain valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("LEAD_CREDIT_COSTS_JSON must be a JSON object.");
  }

  const costs = new Map<string, number>();
  for (const [key, value] of Object.entries(parsed)) {
    const normalized = resolveKnownCategory(key);
    if (!normalized) {
      throw new Error(
        `Unknown contractor trade category in lead credit costs: ${key}.`,
      );
    }
    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value <= 0
    ) {
      throw new Error(
        `Lead credit cost for ${key} must be a positive whole number.`,
      );
    }
    const existing = costs.get(normalized);
    if (existing !== undefined && existing !== value) {
      throw new Error(
        `Conflicting lead credit costs configured for ${normalized}.`,
      );
    }
    costs.set(normalized, value);
  }

  const normalizedCategory = resolveKnownCategory(category);
  return normalizedCategory ? (costs.get(normalizedCategory) ?? null) : null;
}

function getAgingLeadDiscounts(
  raw = process.env.CONTRACTOR_AGING_LEAD_DISCOUNTS_JSON,
): AgingLeadDiscount[] {
  if (raw === undefined || raw.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      "CONTRACTOR_AGING_LEAD_DISCOUNTS_JSON must contain valid JSON.",
    );
  }
  if (!Array.isArray(parsed)) {
    throw new Error("CONTRACTOR_AGING_LEAD_DISCOUNTS_JSON must be an array.");
  }

  const discounts: AgingLeadDiscount[] = [];
  for (const value of parsed) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("Each aging lead discount must be an object.");
    }
    const discount = value as {
      ageDays?: unknown;
      discountPercent?: unknown;
    };
    if (
      typeof discount.ageDays !== "number" ||
      !Number.isSafeInteger(discount.ageDays) ||
      discount.ageDays <= 0 ||
      typeof discount.discountPercent !== "number" ||
      !Number.isSafeInteger(discount.discountPercent) ||
      discount.discountPercent <= 0 ||
      discount.discountPercent > 50
    ) {
      throw new Error(
        "Aging lead discounts require positive whole-day thresholds and percentages capped at 50.",
      );
    }
    discounts.push({
      ageDays: discount.ageDays,
      discountPercent: discount.discountPercent,
    });
  }
  discounts.sort((left, right) => left.ageDays - right.ageDays);
  for (let index = 1; index < discounts.length; index += 1) {
    const current = discounts[index];
    const previous = discounts[index - 1];
    if (
      !current ||
      !previous ||
      current.ageDays === previous.ageDays ||
      current.discountPercent < previous.discountPercent
    ) {
      throw new Error(
        "Aging lead discounts must use unique thresholds and non-decreasing percentages.",
      );
    }
  }
  return discounts;
}

export function getLeadCreditPricing(input: {
  category: string;
  createdAt: Date;
  isVerified: boolean;
  now?: Date;
  rawCosts?: string;
  rawDiscounts?: string;
  rewardsEnabled?: boolean;
}): LeadCreditPricing {
  const baseCost = getLeadCreditCost(input.category, input.rawCosts);
  if (
    baseCost === null ||
    !input.isVerified ||
    (input.rewardsEnabled ??
      isBillingFeatureEnabled("CONTRACTOR_REWARDS")) !== true
  ) {
    return { baseCost, cost: baseCost, discountPercent: 0 };
  }

  const ageDays = Math.floor(
    ((input.now ?? new Date()).getTime() - input.createdAt.getTime()) /
      86_400_000,
  );
  if (ageDays < 0) {
    return { baseCost, cost: baseCost, discountPercent: 0 };
  }
  const applicableDiscounts = getAgingLeadDiscounts(input.rawDiscounts).filter(
    (entry) => ageDays >= entry.ageDays,
  );
  const discount = applicableDiscounts[applicableDiscounts.length - 1];
  if (!discount) {
    return { baseCost, cost: baseCost, discountPercent: 0 };
  }

  return {
    baseCost,
    cost: Math.max(1, Math.ceil((baseCost * (100 - discount.discountPercent)) / 100)),
    discountPercent: discount.discountPercent,
  };
}

export function getIntroPromotionalLeadCredits(
  raw = process.env.NEW_CONTRACTOR_PROMO_LEAD_CREDITS,
): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  if (raw === "0") return 0;
  return parsePositiveInteger(raw, "NEW_CONTRACTOR_PROMO_LEAD_CREDITS");
}

export function getPromotionalCreditGrantCap(
  raw = process.env.MAX_PROMOTIONAL_LEAD_CREDITS_PER_GRANT,
): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  return parsePositiveInteger(raw, "MAX_PROMOTIONAL_LEAD_CREDITS_PER_GRANT");
}

export function allocateLeadCreditDebit(
  balances: LeadCreditBalances,
  cost: number,
  spendOrder: LeadCreditSpendOrder,
): LeadCreditDebit | null {
  if (
    !Number.isSafeInteger(cost) ||
    cost <= 0 ||
    !Number.isSafeInteger(balances.purchased) ||
    !Number.isSafeInteger(balances.promotional) ||
    balances.purchased < 0 ||
    balances.promotional < 0 ||
    balances.purchased + balances.promotional < cost
  ) {
    return null;
  }

  if (spendOrder === "promotional_first") {
    const promotional = Math.min(balances.promotional, cost);
    return {
      purchased: cost - promotional,
      promotional,
    };
  }

  const purchased = Math.min(balances.purchased, cost);
  return {
    purchased,
    promotional: cost - purchased,
  };
}

export function getLeadCreditBalanceField(bucket: LeadCreditBucket) {
  return bucket === "purchased" ? "purchasedBalance" : "promotionalBalance";
}
