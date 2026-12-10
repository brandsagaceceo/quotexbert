export const FINANCIAL_CATEGORIES = ["revenue", "materials", "labour", "subcontractors", "other"] as const;
export const FINANCIAL_BASES = ["actual", "estimated"] as const;
export type FinancialCategory = (typeof FINANCIAL_CATEGORIES)[number];
export type FinancialBasis = (typeof FINANCIAL_BASES)[number];

export function areContractorFinancesEnabled(): boolean {
  if (process.env.CONTRACTOR_FINANCES_ENABLED !== "true" || process.env.CONTRACTOR_FINANCES_DATABASE_READY !== "true") return false;
  return process.env.VERCEL_ENV === "production" ||
    (process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" && process.env.CONTRACTOR_FINANCES_PREVIEW_ENABLED === "true");
}

export function parseFinancialEntry(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const category = FINANCIAL_CATEGORIES.find((item) => item === input.category);
  const basis = FINANCIAL_BASES.find((item) => item === input.basis);
  if (!category || !basis || (basis === "estimated" && category === "revenue") ||
    !Number.isInteger(input.amountCents) || typeof input.amountCents !== "number" ||
    input.amountCents < 1 || input.amountCents > 1_000_000_000 ||
    typeof input.description !== "string" || !input.description.trim() || input.description.trim().length > 250 ||
    typeof input.occurredOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.occurredOn)) return null;
  const occurredOn = new Date(`${input.occurredOn}T00:00:00.000Z`);
  if (!Number.isFinite(occurredOn.getTime()) || occurredOn.toISOString().slice(0, 10) !== input.occurredOn) return null;
  return { basis, category, amountCents: input.amountCents, description: input.description.trim(), occurredOn };
}
