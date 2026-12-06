export type UniversalCreditPurpose = "lead" | "ai";

export function validateUniversalCreditPurchaseAllocation(
  totalCredits: number,
  leadCredits: number,
  aiCredits: number,
): void {
  for (const amount of [totalCredits, leadCredits, aiCredits]) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error("UNIVERSAL_PURCHASE_ALLOCATION_INVALID");
    }
  }
  if (
    totalCredits <= 0 ||
    leadCredits + aiCredits !== totalCredits ||
    !Number.isSafeInteger(leadCredits + aiCredits)
  ) {
    throw new Error("UNIVERSAL_PURCHASE_ALLOCATION_MISMATCH");
  }
}

export function getUniversalCreditRefundPurpose(
  kind: "lead_unlock" | "ai_usage",
  purpose: string,
): UniversalCreditPurpose {
  const expectedPurpose = kind === "lead_unlock" ? "lead" : "ai";
  if (purpose !== expectedPurpose) {
    throw new Error("UNIVERSAL_REFUND_PURPOSE_MISMATCH");
  }
  return expectedPurpose;
}

export function getUniversalCreditBalanceUpdate(
  purpose: UniversalCreditPurpose,
  creditsDelta: number,
) {
  if (purpose === "lead") {
    return {
      where:
        creditsDelta < 0
          ? { leadBalanceCredits: { gte: -creditsDelta } }
          : {},
      data: { leadBalanceCredits: { increment: creditsDelta } },
    };
  }

  return {
    where:
      creditsDelta < 0
        ? { aiBalanceCredits: { gte: -creditsDelta } }
        : {},
    data: { aiBalanceCredits: { increment: creditsDelta } },
  };
}
