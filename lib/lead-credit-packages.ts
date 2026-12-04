export interface LeadCreditPackage {
  id: string;
  priceId: string;
  credits: number;
}

export type LeadCreditPackageCatalog = Record<string, LeadCreditPackage>;

export function parseLeadCreditPackageCatalog(
  raw: string | undefined,
): LeadCreditPackageCatalog {
  if (raw === undefined || raw.trim() === "") return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("LEAD_CREDIT_PACKAGES_JSON must contain valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("LEAD_CREDIT_PACKAGES_JSON must be a JSON object.");
  }

  const catalog: LeadCreditPackageCatalog = {};
  const usedPriceIds = new Set<string>();
  for (const [id, value] of Object.entries(parsed)) {
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(id)) {
      throw new Error(`Invalid lead credit package identifier: ${id}.`);
    }
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      !("priceId" in value) ||
      !("credits" in value)
    ) {
      throw new Error(`Lead credit package ${id} is incomplete.`);
    }
    const packageValue = value as { priceId?: unknown; credits?: unknown };
    if (
      typeof packageValue.priceId !== "string" ||
      !/^price_[A-Za-z0-9]+$/.test(packageValue.priceId)
    ) {
      throw new Error(`Lead credit package ${id} has an invalid Stripe Price ID.`);
    }
    if (
      typeof packageValue.credits !== "number" ||
      !Number.isSafeInteger(packageValue.credits) ||
      packageValue.credits <= 0
    ) {
      throw new Error(`Lead credit package ${id} must grant a positive whole number of credits.`);
    }
    if (usedPriceIds.has(packageValue.priceId)) {
      throw new Error("A Stripe Price ID cannot be assigned to multiple credit packages.");
    }
    usedPriceIds.add(packageValue.priceId);
    catalog[id] = {
      id,
      priceId: packageValue.priceId,
      credits: packageValue.credits,
    };
  }

  return catalog;
}

export function getLeadCreditPackage(
  packageId: string,
  raw = process.env.LEAD_CREDIT_PACKAGES_JSON,
): LeadCreditPackage | null {
  const catalog = parseLeadCreditPackageCatalog(raw);
  return Object.hasOwn(catalog, packageId)
    ? (catalog[packageId] ?? null)
    : null;
}
