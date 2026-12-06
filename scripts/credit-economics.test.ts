import assert from "node:assert/strict";
import { estimateCreditEconomics } from "../lib/credit-economics";

const estimate = estimateCreditEconomics({
  monthlyPriceCents: 10_000,
  leadCreditAllowance: 1_000,
  aiCreditAllowance: 1_000,
  leadRedemptionBps: 5_000,
  leadCostMicrosPerCredit: 2_000,
  aiRedemptionBps: 10_000,
  aiCostMicrosPerCredit: 500,
  processorFeeBps: 290,
  processorFixedFeeCents: 30,
  affiliateCommissionBps: 2_000,
  customerAcquisitionCostCents: 300,
  refundCostCents: 40,
  storageCostCents: 10,
  messagingCostCents: 20,
  hostingCostCents: 30,
  platformFeeCostCents: 15,
});

assert.deepEqual(estimate, {
  isScenario: true,
  leadCostCents: 100,
  aiCostCents: 50,
  processorCostCents: 320,
  affiliateCommissionCents: 2_000,
  customerAcquisitionCostCents: 300,
  refundCostCents: 40,
  storageCostCents: 10,
  messagingCostCents: 20,
  hostingCostCents: 30,
  platformFeeCostCents: 15,
  contributionCents: 7_115,
  contributionMarginBps: 7_115,
});

assert.throws(
  () =>
    estimateCreditEconomics({
      monthlyPriceCents: 1_000,
      leadCreditAllowance: 0,
      aiCreditAllowance: 0,
      leadRedemptionBps: 10_001,
      leadCostMicrosPerCredit: 0,
      aiRedemptionBps: 0,
      aiCostMicrosPerCredit: 0,
      processorFeeBps: 0,
      processorFixedFeeCents: 0,
      affiliateCommissionBps: 0,
      customerAcquisitionCostCents: 0,
      refundCostCents: 0,
      storageCostCents: 0,
      messagingCostCents: 0,
      hostingCostCents: 0,
      platformFeeCostCents: 0,
    }),
  /INVALID_LEAD_REDEMPTION_BPS/,
);

assert.throws(
  () =>
    estimateCreditEconomics({
      monthlyPriceCents: 0,
      leadCreditAllowance: 0,
      aiCreditAllowance: 0,
      leadRedemptionBps: 0,
      leadCostMicrosPerCredit: 0,
      aiRedemptionBps: 0,
      aiCostMicrosPerCredit: 0,
      processorFeeBps: 0,
      processorFixedFeeCents: 0,
      affiliateCommissionBps: 0,
      customerAcquisitionCostCents: 0,
      refundCostCents: 0,
      storageCostCents: 0,
      messagingCostCents: 0,
      hostingCostCents: 0,
      platformFeeCostCents: 0,
    }),
  /INVALID_MONTHLY_PRICE/,
);

assert.throws(
  () =>
    estimateCreditEconomics({
      monthlyPriceCents: 1_000,
      leadCreditAllowance: Number.MAX_SAFE_INTEGER,
      aiCreditAllowance: 0,
      leadRedemptionBps: 10_000,
      leadCostMicrosPerCredit: Number.MAX_SAFE_INTEGER,
      aiRedemptionBps: 0,
      aiCostMicrosPerCredit: 0,
      processorFeeBps: 0,
      processorFixedFeeCents: 0,
      affiliateCommissionBps: 0,
      customerAcquisitionCostCents: 0,
      refundCostCents: 0,
      storageCostCents: 0,
      messagingCostCents: 0,
      hostingCostCents: 0,
      platformFeeCostCents: 0,
    }),
  /CREDIT_ECONOMICS_COST_OVERFLOW/,
);

console.log("Credit unit-economics scenario tests passed");
