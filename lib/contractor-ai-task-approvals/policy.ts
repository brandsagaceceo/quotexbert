export type EstimateOutput = {
  scope: string;
  estimatedLaborHours: number;
  confidence: number;
};

export type EstimateFundingPlan = {
  aiWalletCredits: number;
  purchasedUniversalCredits: number;
};

export function parseEstimateOutput(value: unknown): EstimateOutput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.scope !== "string" ||
    !record.scope.trim() ||
    record.scope.length > 1_500 ||
    typeof record.estimatedLaborHours !== "number" ||
    !Number.isFinite(record.estimatedLaborHours) ||
    record.estimatedLaborHours <= 0 ||
    record.estimatedLaborHours > 1_000 ||
    typeof record.confidence !== "number" ||
    !Number.isFinite(record.confidence) ||
    record.confidence < 0 ||
    record.confidence > 1
  ) {
    return null;
  }
  return {
    scope: record.scope.trim(),
    estimatedLaborHours: record.estimatedLaborHours,
    confidence: record.confidence,
  };
}

export function planEstimateFunding(
  requiredCredits: number,
  aiWalletBalance: number,
  purchasedUniversalBalance: number,
  allowPurchasedFallback: boolean,
): EstimateFundingPlan | null {
  if (
    !Number.isSafeInteger(requiredCredits) ||
    requiredCredits <= 0 ||
    !Number.isSafeInteger(aiWalletBalance) ||
    aiWalletBalance < 0 ||
    !Number.isSafeInteger(purchasedUniversalBalance) ||
    purchasedUniversalBalance < 0
  ) {
    return null;
  }
  const aiWalletCredits = Math.min(requiredCredits, aiWalletBalance);
  const purchasedUniversalCredits = requiredCredits - aiWalletCredits;
  if (
    purchasedUniversalCredits > 0 &&
    (!allowPurchasedFallback ||
      purchasedUniversalCredits > purchasedUniversalBalance)
  ) {
    return null;
  }
  return { aiWalletCredits, purchasedUniversalCredits };
}
