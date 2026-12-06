export interface CreditBalanceSources {
  lead: number | null;
  ai: number | null;
  universal?: number | null;
}

export interface UnifiedCreditBalance {
  totalCredits: number;
  leadCredits: number;
  aiCredits: number;
  universalCredits: number;
}

function assertValidCreditBalance(
  balance: number | null | undefined,
): asserts balance is number {
  if (
    typeof balance !== "number" ||
    !Number.isSafeInteger(balance) ||
    balance < 0
  ) {
    throw new Error("CREDIT_BALANCE_INVALID");
  }
}

export function getUnifiedCreditBalance(
  sources: CreditBalanceSources,
): UnifiedCreditBalance | null {
  const universalCredits = Object.prototype.hasOwnProperty.call(
    sources,
    "universal",
  )
    ? sources.universal
    : 0;
  if (sources.lead == null || sources.ai == null || universalCredits == null) {
    return null;
  }

  assertValidCreditBalance(sources.lead);
  assertValidCreditBalance(sources.ai);
  assertValidCreditBalance(universalCredits);

  const totalCredits = sources.lead + sources.ai + universalCredits;
  if (!Number.isSafeInteger(totalCredits)) {
    throw new Error("CREDIT_BALANCE_TOTAL_INVALID");
  }

  return {
    totalCredits,
    leadCredits: sources.lead,
    aiCredits: sources.ai,
    universalCredits,
  };
}
