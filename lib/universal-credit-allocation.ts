export type UniversalCreditPurpose = "lead" | "ai";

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
