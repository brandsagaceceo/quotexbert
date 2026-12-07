export interface AiEconomicsAggregateRow {
  status: string;
  operation_count: string;
  input_tokens: string;
  cached_input_tokens: string;
  output_tokens: string;
  credits_charged: string;
  credits_reserved: string;
  provider_cost_usd_micros: string | null;
  cost_recorded_operations: string;
}

export interface AiEconomicsTotals {
  completedOperations: bigint;
  refundedOperations: bigint;
  pendingReservations: bigint;
  inputTokens: bigint;
  cachedInputTokens: bigint;
  outputTokens: bigint;
  creditsCharged: bigint;
  creditsReturned: bigint;
  creditsReserved: bigint;
  providerCostUsdMicros: bigint;
  refundedProviderCostUsdMicros: bigint;
  costRecordedOperations: bigint;
  refundedCostRecordedOperations: bigint;
  operationsWithoutRecordedCost: bigint;
  refundedOperationsWithoutRecordedCost: bigint;
}

function parseAggregateInteger(value: string | null | undefined): bigint {
  if (!value || !/^\d+$/.test(value)) {
    throw new Error("AI_ECONOMICS_AGGREGATE_INVALID");
  }
  return BigInt(value);
}

export function summarizeAiEconomicsRows(
  rows: AiEconomicsAggregateRow[],
): AiEconomicsTotals {
  const totals = rows.reduce(
    (summary, row) => {
      const operationCount = parseAggregateInteger(row.operation_count);
      if (row.status === "settled") {
        summary.completedOperations += operationCount;
        summary.inputTokens += parseAggregateInteger(row.input_tokens);
        summary.cachedInputTokens += parseAggregateInteger(
          row.cached_input_tokens,
        );
        summary.outputTokens += parseAggregateInteger(row.output_tokens);
        summary.creditsCharged += parseAggregateInteger(row.credits_charged);
        summary.providerCostUsdMicros += parseAggregateInteger(
          row.provider_cost_usd_micros ?? "0",
        );
        summary.costRecordedOperations += parseAggregateInteger(
          row.cost_recorded_operations,
        );
      } else if (row.status === "refunded") {
        summary.refundedOperations += operationCount;
        summary.creditsReturned += parseAggregateInteger(row.credits_reserved);
        summary.refundedProviderCostUsdMicros += parseAggregateInteger(
          row.provider_cost_usd_micros ?? "0",
        );
        summary.refundedCostRecordedOperations += parseAggregateInteger(
          row.cost_recorded_operations,
        );
      } else {
        summary.pendingReservations += operationCount;
        summary.creditsReserved += parseAggregateInteger(row.credits_reserved);
      }
      return summary;
    },
    {
      completedOperations: BigInt(0),
      refundedOperations: BigInt(0),
      pendingReservations: BigInt(0),
      inputTokens: BigInt(0),
      cachedInputTokens: BigInt(0),
      outputTokens: BigInt(0),
      creditsCharged: BigInt(0),
      creditsReturned: BigInt(0),
      creditsReserved: BigInt(0),
      providerCostUsdMicros: BigInt(0),
      refundedProviderCostUsdMicros: BigInt(0),
      costRecordedOperations: BigInt(0),
      refundedCostRecordedOperations: BigInt(0),
      operationsWithoutRecordedCost: BigInt(0),
      refundedOperationsWithoutRecordedCost: BigInt(0),
    },
  );

  totals.operationsWithoutRecordedCost =
    totals.completedOperations - totals.costRecordedOperations;
  totals.refundedOperationsWithoutRecordedCost =
    totals.refundedOperations - totals.refundedCostRecordedOperations;
  if (
    totals.operationsWithoutRecordedCost < BigInt(0) ||
    totals.refundedOperationsWithoutRecordedCost < BigInt(0)
  ) {
    throw new Error("AI_ECONOMICS_COST_COUNT_INVALID");
  }
  return totals;
}
