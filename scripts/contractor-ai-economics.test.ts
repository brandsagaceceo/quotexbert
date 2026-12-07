import assert from "node:assert/strict";
import { summarizeAiEconomicsRows } from "@/lib/contractor-ai-economics";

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
