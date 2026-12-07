export type AiCreditAlertThreshold = 25 | 10 | 0;

const AI_CREDIT_ALERT_THRESHOLDS = [25, 10, 0] as const;

export function isAiCreditAlertThreshold(
  value: number,
): value is AiCreditAlertThreshold {
  return AI_CREDIT_ALERT_THRESHOLDS.some((threshold) => threshold === value);
}

export function getCrossedAiCreditAlertThresholds(
  baselineCredits: number,
  remainingCredits: number,
): AiCreditAlertThreshold[] {
  if (
    !Number.isSafeInteger(baselineCredits) ||
    !Number.isSafeInteger(remainingCredits) ||
    baselineCredits <= 0 ||
    remainingCredits < 0
  ) {
    return [];
  }
  return AI_CREDIT_ALERT_THRESHOLDS.filter(
    (threshold) =>
      BigInt(remainingCredits) * BigInt(100) <=
      BigInt(baselineCredits) * BigInt(threshold),
  );
}
