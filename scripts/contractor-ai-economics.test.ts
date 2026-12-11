import assert from "node:assert/strict";
import { estimateAiPayAsYouGoScenario, summarizeAiEconomicsRows } from "@/lib/contractor-ai-economics";

const totals = summarizeAiEconomicsRows([
  {
    status: "settled",
    operation_count: "2",
    input_tokens: "150",
    cached_input_tokens: "25",
    output_tokens: "50",
    credits_charged: "30",
    credits_reserved: "0",
    provider_cost_usd_micros: "125",
    cost_recorded_operations: "2",
  },
  {
    status: "refunded",
    operation_count: "1",
    input_tokens: "0",
    cached_input_tokens: "0",
    output_tokens: "0",
    credits_charged: "0",
    credits_reserved: "10",
    provider_cost_usd_micros: "40",
    cost_recorded_operations: "1",
  },
  {
    status: "refunded",
    operation_count: "1",
    input_tokens: "0",
    cached_input_tokens: "0",
    output_tokens: "0",
    credits_charged: "0",
    credits_reserved: "15",
    provider_cost_usd_micros: null,
    cost_recorded_operations: "0",
  },
  {
    status: "reserved",
    operation_count: "1",
    input_tokens: "0",
    cached_input_tokens: "0",
    output_tokens: "0",
    credits_charged: "0",
    credits_reserved: "20",
    provider_cost_usd_micros: null,
    cost_recorded_operations: "0",
  },
]);

assert.equal(totals.completedOperations, BigInt(2));
assert.equal(totals.refundedOperations, BigInt(2));
assert.equal(totals.pendingReservations, BigInt(1));
assert.equal(totals.providerCostUsdMicros, BigInt(125));
assert.equal(totals.refundedProviderCostUsdMicros, BigInt(40));
assert.equal(totals.creditsReturned, BigInt(25));
assert.equal(totals.creditsReserved, BigInt(20));
assert.equal(totals.refundedOperationsWithoutRecordedCost, BigInt(1));

const scenario = {
  packageCredits: 100, usdToCadMicros: 1_250_000, targetMarginBps: 2000,
  processorFeeBps: 300, processorFixedCents: 25, overheadCents: 0,
};
assert.throws(() => estimateAiPayAsYouGoScenario(totals, scenario), /AI_SCENARIO_INSUFFICIENT_DATA/);
const completeTotals = {
  ...totals, completedOperations: BigInt(2), refundedOperations: BigInt(0),
  pendingReservations: BigInt(0), creditsCharged: BigInt(100),
  providerCostUsdMicros: BigInt(1_000_000), refundedProviderCostUsdMicros: BigInt(0),
  operationsWithoutRecordedCost: BigInt(0), refundedOperationsWithoutRecordedCost: BigInt(0),
};
assert.deepEqual(estimateAiPayAsYouGoScenario(completeTotals, scenario), {
  isScenario: true, providerCostCadCents: 125, minimumPriceCadCents: 195,
});
assert.equal(estimateAiPayAsYouGoScenario({
  ...completeTotals, refundedProviderCostUsdMicros: BigInt(100_000),
}, scenario).providerCostCadCents, 138);
assert.throws(() => estimateAiPayAsYouGoScenario(completeTotals, { ...scenario, targetMarginBps: 9700 }), /AI_SCENARIO_INPUT_INVALID/);
assert.throws(() => estimateAiPayAsYouGoScenario(completeTotals, { ...scenario, usdToCadMicros: 0 }), /AI_SCENARIO_INPUT_INVALID/);
assert.throws(() => estimateAiPayAsYouGoScenario(completeTotals, { ...scenario, packageCredits: -1 }), /AI_SCENARIO_INPUT_INVALID/);

assert.throws(
  () =>
    summarizeAiEconomicsRows([
      {
        status: "settled",
        operation_count: "1",
        input_tokens: "0",
        cached_input_tokens: "0",
        output_tokens: "0",
        credits_charged: "0",
        credits_reserved: "0",
        provider_cost_usd_micros: "0",
        cost_recorded_operations: "2",
      },
    ]),
  /AI_ECONOMICS_COST_COUNT_INVALID/,
);

console.log("Contractor AI economics tests passed");
