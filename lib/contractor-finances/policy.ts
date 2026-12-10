export const FINANCIAL_CATEGORIES = ["revenue", "materials", "labour", "subcontractors", "other"] as const;
export const FINANCIAL_BASES = ["actual", "estimated"] as const;
export type FinancialCategory = (typeof FINANCIAL_CATEGORIES)[number];
export type FinancialBasis = (typeof FINANCIAL_BASES)[number];

export function areContractorFinancesEnabled(): boolean {
  if (process.env.CONTRACTOR_FINANCES_ENABLED !== "true" || process.env.CONTRACTOR_FINANCES_DATABASE_READY !== "true") return false;
  return process.env.VERCEL_ENV === "production" ||
    (process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" && process.env.CONTRACTOR_FINANCES_PREVIEW_ENABLED === "true");
}

export function areContractorReceiptsEnabled(): boolean {
  return areContractorFinancesEnabled() && process.env.CONTRACTOR_RECEIPTS_ENABLED === "true" &&
    process.env.CONTRACTOR_RECEIPT_REGISTRY_DATABASE_READY === "true";
}

export function areContractorFinanceQuoteSelectionsEnabled(): boolean {
  return areContractorFinancesEnabled() &&
    process.env.CONTRACTOR_FINANCE_QUOTES_ENABLED === "true" &&
    process.env.CONTRACTOR_FINANCE_QUOTES_DATABASE_READY === "true";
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
  const isExpense = basis === "actual" && category !== "revenue";
  const hasReceiptDetails = ["merchant", "subtotalCents", "taxCents"].some((key) => key in input);
  if (!isExpense && hasReceiptDetails &&
    (input.merchant !== "" || input.subtotalCents !== null || input.taxCents !== null)) return null;
  if (!isExpense) {
    return { basis, category, amountCents: input.amountCents, description: input.description.trim(), occurredOn,
      merchant: null, subtotalCents: null, taxCents: null };
  }
  if (!hasReceiptDetails) return { basis, category, amountCents: input.amountCents, description: input.description.trim(), occurredOn };
  if (typeof input.merchant !== "string" || input.merchant.trim().length > 200 ||
    (input.subtotalCents !== null && (!Number.isInteger(input.subtotalCents) || typeof input.subtotalCents !== "number" || input.subtotalCents < 0 || input.subtotalCents > 1_000_000_000)) ||
    (input.taxCents !== null && (!Number.isInteger(input.taxCents) || typeof input.taxCents !== "number" || input.taxCents < 0 || input.taxCents > 1_000_000_000))) return null;
  return { basis, category, amountCents: input.amountCents, description: input.description.trim(), occurredOn,
    merchant: input.merchant.trim() || null, subtotalCents: input.subtotalCents, taxCents: input.taxCents };
}
