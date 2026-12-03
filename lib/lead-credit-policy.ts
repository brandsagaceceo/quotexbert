import {
  ALL_CATEGORIES,
  normalizeCategory,
  SIMPLE_CATEGORIES,
} from "@/lib/categories";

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
