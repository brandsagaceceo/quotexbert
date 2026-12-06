export interface CreditEconomicsScenario {
  monthlyPriceCents: number;
  leadCreditAllowance: number;
  aiCreditAllowance: number;
  leadRedemptionBps: number;
  leadCostMicrosPerCredit: number;
  aiRedemptionBps: number;
  aiCostMicrosPerCredit: number;
  processorFeeBps: number;
  processorFixedFeeCents: number;
  affiliateCommissionBps: number;
  customerAcquisitionCostCents: number;
  refundCostCents: number;
  storageCostCents: number;
  messagingCostCents: number;
  hostingCostCents: number;
  platformFeeCostCents: number;
}

export interface CreditEconomicsEstimate {
  isScenario: true;
  leadCostCents: number;
  aiCostCents: number;
  processorCostCents: number;
  affiliateCommissionCents: number;
  customerAcquisitionCostCents: number;
  refundCostCents: number;
  storageCostCents: number;
  messagingCostCents: number;
  hostingCostCents: number;
  platformFeeCostCents: number;
  contributionCents: number;
  contributionMarginBps: number;
}

function assertNonNegativeSafeInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`INVALID_${field.toUpperCase()}`);
  }
}

function assertRateBps(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < 0 || value > 10_000) {
    throw new Error(`INVALID_${field.toUpperCase()}`);
  }
}

function expectedCostCents(
  allowanceCredits: number,
  redemptionBps: number,
  costMicrosPerCredit: number,
): number {
  const expectedMicros =
    BigInt(allowanceCredits) *
    BigInt(redemptionBps) *
    BigInt(costMicrosPerCredit);
  const cents = (expectedMicros + BigInt(50_000_000)) / BigInt(100_000_000);
  const result = Number(cents);
  if (!Number.isSafeInteger(result)) {
    throw new Error("CREDIT_ECONOMICS_COST_OVERFLOW");
  }
  return result;
}

function basisPointCostCents(amountCents: number, rateBps: number): number {
  const cents =
    (BigInt(amountCents) * BigInt(rateBps) + BigInt(5_000)) / BigInt(10_000);
  const result = Number(cents);
  if (!Number.isSafeInteger(result)) {
    throw new Error("CREDIT_ECONOMICS_COST_OVERFLOW");
  }
  return result;
}

function toSafeInteger(value: bigint, errorCode: string): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error(errorCode);
  return result;
}

function roundedRatio(numerator: bigint, denominator: bigint): bigint {
  const zero = BigInt(0);
  const sign = numerator < zero ? BigInt(-1) : BigInt(1);
  const magnitude = numerator < zero ? -numerator : numerator;
  return sign * ((magnitude + denominator / BigInt(2)) / denominator);
}

export function estimateCreditEconomics(
  scenario: CreditEconomicsScenario,
): CreditEconomicsEstimate {
  assertNonNegativeSafeInteger(scenario.monthlyPriceCents, "monthly_price");
  if (scenario.monthlyPriceCents === 0) {
    throw new Error("INVALID_MONTHLY_PRICE");
  }
  assertNonNegativeSafeInteger(
    scenario.leadCreditAllowance,
    "lead_credit_allowance",
  );
  assertNonNegativeSafeInteger(
    scenario.aiCreditAllowance,
    "ai_credit_allowance",
  );
  assertNonNegativeSafeInteger(
    scenario.leadCostMicrosPerCredit,
    "lead_cost_micros_per_credit",
  );
  assertNonNegativeSafeInteger(
    scenario.aiCostMicrosPerCredit,
    "ai_cost_micros_per_credit",
  );
  assertNonNegativeSafeInteger(
    scenario.processorFixedFeeCents,
    "processor_fixed_fee_cents",
  );
  assertNonNegativeSafeInteger(
    scenario.customerAcquisitionCostCents,
    "customer_acquisition_cost_cents",
  );
  assertNonNegativeSafeInteger(scenario.refundCostCents, "refund_cost_cents");
  assertNonNegativeSafeInteger(scenario.storageCostCents, "storage_cost_cents");
  assertNonNegativeSafeInteger(
    scenario.messagingCostCents,
    "messaging_cost_cents",
  );
  assertNonNegativeSafeInteger(scenario.hostingCostCents, "hosting_cost_cents");
  assertNonNegativeSafeInteger(
    scenario.platformFeeCostCents,
    "platform_fee_cost_cents",
  );
  assertRateBps(scenario.leadRedemptionBps, "lead_redemption_bps");
  assertRateBps(scenario.aiRedemptionBps, "ai_redemption_bps");
  assertRateBps(scenario.processorFeeBps, "processor_fee_bps");
  assertRateBps(scenario.affiliateCommissionBps, "affiliate_commission_bps");

  const leadCostCents = expectedCostCents(
    scenario.leadCreditAllowance,
    scenario.leadRedemptionBps,
    scenario.leadCostMicrosPerCredit,
  );
  const aiCostCents = expectedCostCents(
    scenario.aiCreditAllowance,
    scenario.aiRedemptionBps,
    scenario.aiCostMicrosPerCredit,
  );
  const processorCostCents = toSafeInteger(
    BigInt(
      basisPointCostCents(scenario.monthlyPriceCents, scenario.processorFeeBps),
    ) + BigInt(scenario.processorFixedFeeCents),
    "CREDIT_ECONOMICS_COST_OVERFLOW",
  );
  const affiliateCommissionCents = basisPointCostCents(
    scenario.monthlyPriceCents,
    scenario.affiliateCommissionBps,
  );
  const contributionCentsBigInt =
    BigInt(scenario.monthlyPriceCents) -
    BigInt(leadCostCents) -
    BigInt(aiCostCents) -
    BigInt(processorCostCents) -
    BigInt(affiliateCommissionCents) -
    BigInt(scenario.customerAcquisitionCostCents) -
    BigInt(scenario.refundCostCents) -
    BigInt(scenario.storageCostCents) -
    BigInt(scenario.messagingCostCents) -
    BigInt(scenario.hostingCostCents) -
    BigInt(scenario.platformFeeCostCents);
  const contributionCents = toSafeInteger(
    contributionCentsBigInt,
    "CREDIT_ECONOMICS_CONTRIBUTION_OVERFLOW",
  );
  const contributionMarginBps = toSafeInteger(
    roundedRatio(
      contributionCentsBigInt * BigInt(10_000),
      BigInt(scenario.monthlyPriceCents),
    ),
    "CREDIT_ECONOMICS_MARGIN_OVERFLOW",
  );

  return {
    isScenario: true,
    leadCostCents,
    aiCostCents,
    processorCostCents,
    affiliateCommissionCents,
    customerAcquisitionCostCents: scenario.customerAcquisitionCostCents,
    refundCostCents: scenario.refundCostCents,
    storageCostCents: scenario.storageCostCents,
    messagingCostCents: scenario.messagingCostCents,
    hostingCostCents: scenario.hostingCostCents,
    platformFeeCostCents: scenario.platformFeeCostCents,
    contributionCents,
    contributionMarginBps,
  };
}
