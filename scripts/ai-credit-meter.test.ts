import assert from "node:assert/strict";
import {
  allocateAiCreditSettlement,
  allocateAiCreditSources,
  calculateActualAiCredits,
  calculateAiCreditSpendFromEntries,
  calculateProviderCostUsdMicros,
  calculateReservedAiCredits,
  estimateInputTokenUpperBound,
  getAiCreditSpendLimitViolation,
  getAiCreditMeterConfig,
  isValidAiCreditRequestId,
} from "@/lib/ai-credit-meter";

const configNames = [
  "AI_PREPAID_METER_MODEL",
  "AI_PREPAID_INPUT_CREDITS_PER_MILLION",
  "AI_PREPAID_CACHED_INPUT_CREDITS_PER_MILLION",
  "AI_PREPAID_OUTPUT_CREDITS_PER_MILLION",
  "AI_PREPAID_INPUT_COST_USD_MICROS_PER_MILLION",
  "AI_PREPAID_CACHED_INPUT_COST_USD_MICROS_PER_MILLION",
  "AI_PREPAID_OUTPUT_COST_USD_MICROS_PER_MILLION",
  "AI_PREPAID_DAILY_CREDIT_LIMIT",
  "AI_PREPAID_MONTHLY_CREDIT_LIMIT",
  "AI_PREPAID_MAX_INPUT_TOKENS",
  "AI_PREPAID_LOW_BALANCE_THRESHOLD",
  "AI_PREPAID_ALTERNATE_METER_MODEL",
  "AI_PREPAID_ALTERNATE_INPUT_CREDITS_PER_MILLION",
  "AI_PREPAID_ALTERNATE_CACHED_INPUT_CREDITS_PER_MILLION",
  "AI_PREPAID_ALTERNATE_OUTPUT_CREDITS_PER_MILLION",
  "AI_PREPAID_ALTERNATE_INPUT_COST_USD_MICROS_PER_MILLION",
  "AI_PREPAID_ALTERNATE_CACHED_INPUT_COST_USD_MICROS_PER_MILLION",
  "AI_PREPAID_ALTERNATE_OUTPUT_COST_USD_MICROS_PER_MILLION",
] as const;
const originals = new Map(
  configNames.map((name) => [name, process.env[name]]),
);

try {
  for (const name of configNames) delete process.env[name];
  assert.equal(getAiCreditMeterConfig("gpt-6-astra"), null);

  Object.assign(process.env, {
    AI_PREPAID_METER_MODEL: "gpt-6-astra",
    AI_PREPAID_INPUT_CREDITS_PER_MILLION: "1000",
    AI_PREPAID_CACHED_INPUT_CREDITS_PER_MILLION: "500",
    AI_PREPAID_OUTPUT_CREDITS_PER_MILLION: "2000",
    AI_PREPAID_INPUT_COST_USD_MICROS_PER_MILLION: "1000000",
    AI_PREPAID_CACHED_INPUT_COST_USD_MICROS_PER_MILLION: "500000",
    AI_PREPAID_OUTPUT_COST_USD_MICROS_PER_MILLION: "2000000",
    AI_PREPAID_DAILY_CREDIT_LIMIT: "12000",
    AI_PREPAID_MONTHLY_CREDIT_LIMIT: "50000",
    AI_PREPAID_MAX_INPUT_TOKENS: "40000",
    AI_PREPAID_LOW_BALANCE_THRESHOLD: "100",
  });
  const config = getAiCreditMeterConfig("gpt-6-astra");
  assert.ok(config);
  assert.equal(config.lowBalanceThreshold, 100);
  assert.equal(getAiCreditMeterConfig("gpt-4o"), null);
  process.env.AI_PREPAID_OUTPUT_CREDITS_PER_MILLION = "0";
  assert.equal(getAiCreditMeterConfig("gpt-6-astra"), null);
  process.env.AI_PREPAID_OUTPUT_CREDITS_PER_MILLION = "2000";
  process.env.AI_PREPAID_ALTERNATE_METER_MODEL = "routine-model";
  assert.equal(getAiCreditMeterConfig("routine-model"), null);
  Object.assign(process.env, {
    AI_PREPAID_ALTERNATE_INPUT_CREDITS_PER_MILLION: "100",
    AI_PREPAID_ALTERNATE_CACHED_INPUT_CREDITS_PER_MILLION: "50",
    AI_PREPAID_ALTERNATE_OUTPUT_CREDITS_PER_MILLION: "200",
    AI_PREPAID_ALTERNATE_INPUT_COST_USD_MICROS_PER_MILLION: "100000",
    AI_PREPAID_ALTERNATE_CACHED_INPUT_COST_USD_MICROS_PER_MILLION: "50000",
    AI_PREPAID_ALTERNATE_OUTPUT_COST_USD_MICROS_PER_MILLION: "200000",
  });
  const routineConfig = getAiCreditMeterConfig("routine-model");
  assert.ok(routineConfig);
  assert.equal(routineConfig.dailyCreditLimit, config.dailyCreditLimit);
  assert.equal(routineConfig.monthlyCreditLimit, config.monthlyCreditLimit);
  assert.equal(calculateActualAiCredits({ inputTokens: 1_000_000, cachedInputTokens: 0, outputTokens: 0 }, routineConfig), 100);
  assert.equal(calculateProviderCostUsdMicros({ inputTokens: 1_000_000, cachedInputTokens: 0, outputTokens: 0 }, routineConfig), BigInt(100_000));
  assert.equal(getAiCreditMeterConfig("gpt-6-astra")?.inputCreditsPerMillion, 1000);
  process.env.AI_PREPAID_ALTERNATE_OUTPUT_CREDITS_PER_MILLION = "0";
  assert.equal(getAiCreditMeterConfig("routine-model"), null);
  assert.ok(getAiCreditMeterConfig("gpt-6-astra"));
  process.env.AI_PREPAID_ALTERNATE_METER_MODEL = "gpt-6-astra";
  assert.equal(getAiCreditMeterConfig("gpt-6-astra"), null, "duplicate model configuration must fail closed");
  assert.equal(
    calculateReservedAiCredits(1_000, 100, config),
    2,
    "reservation should use the more conservative input rate and max output",
  );
  assert.equal(
    calculateReservedAiCredits(40_001, 100, config),
    null,
    "requests above the configured token cap must fail closed",
  );

  const usage = {
    inputTokens: 2_000_000,
    cachedInputTokens: 500_000,
    outputTokens: 1_000_000,
  };
  assert.equal(calculateActualAiCredits(usage, config), 3_750);
  assert.equal(calculateProviderCostUsdMicros(usage, config), BigInt(3_750_000));
  assert.ok(estimateInputTokenUpperBound({ prompt: "renovation plan" })! > 15);

  const allocations = allocateAiCreditSources(
    11,
    { trial: 5, subscription: 3, legacy: 7 },
    10,
    true,
  );
  assert.deepEqual(allocations, [
    { source: "trial", credits: 5 },
    { source: "subscription", credits: 3 },
    { source: "legacy", credits: 3 },
  ]);
  assert.equal(
    allocateAiCreditSources(11, { trial: 5 }, 5, false),
    null,
    "universal credits must not be used unless fallback is enabled",
  );
  assert.deepEqual(
    allocateAiCreditSources(8, { subscription: 3 }, 5, true),
    [
      { source: "subscription", credits: 3 },
      { source: "purchased", credits: 5 },
    ],
  );

  const reservations = [
    {
      wallet: "ai" as const,
      source: "trial" as const,
      usageId: "usage:trial",
      idempotencyKey: "reserve:trial",
      credits: 5,
    },
    {
      wallet: "ai" as const,
      source: "subscription" as const,
      usageId: "usage:subscription",
      idempotencyKey: "reserve:subscription",
      credits: 3,
    },
  ];
  assert.deepEqual(
    allocateAiCreditSettlement(reservations, 6)?.map((item) => ({
      source: item.item.source,
      chargedCredits: item.chargedCredits,
      releasedCredits: item.releasedCredits,
    })),
    [
      { source: "trial", chargedCredits: 5, releasedCredits: 0 },
      { source: "subscription", chargedCredits: 1, releasedCredits: 2 },
    ],
  );
  assert.equal(allocateAiCreditSettlement(reservations, 9), null);
  assert.equal(allocateAiCreditSettlement(reservations, -1), null);
  assert.equal(
    getAiCreditSpendLimitViolation(11_990, 1, 11, config),
    "daily_limit",
  );
  assert.equal(
    getAiCreditSpendLimitViolation(0, 49_990, 11, config),
    "monthly_limit",
  );
  assert.equal(getAiCreditSpendLimitViolation(10, 10, 10, config), null);
  assert.equal(
    calculateAiCreditSpendFromEntries([
      {
        kind: "usage",
        creditsDelta: -10,
        metadata: {
          meteringVersion: 1,
          meteringStatus: "settled",
          settledCredits: 6,
        },
      },
      {
        kind: "adjustment",
        creditsDelta: 4,
        metadata: { meteringVersion: 1, meteringStatus: "settled" },
      },
      {
        kind: "usage",
        creditsDelta: -20,
        metadata: { meteringVersion: 1, meteringStatus: "refunded" },
      },
      {
        kind: "usage",
        creditsDelta: -2,
        metadata: { meteringVersion: 1, meteringStatus: "reserved" },
      },
      { kind: "usage", creditsDelta: -3, metadata: null },
    ]),
    11,
    "spend limits count settled credits once and reserve pending usage conservatively",
  );
  assert.throws(
    () =>
      calculateAiCreditSpendFromEntries([
        {
          kind: "usage",
          creditsDelta: -10,
          metadata: {
            meteringVersion: 1,
            meteringStatus: "settled",
            settledCredits: "6",
          },
        },
      ]),
    /AI_CREDIT_SPEND_SUM_INVALID/,
  );
  assert.equal(
    isValidAiCreditRequestId("550e8400-e29b-41d4-a716-446655440000"),
    true,
  );
  assert.equal(isValidAiCreditRequestId("not-a-request-id"), false);
  console.log("AI credit meter tests passed");
} finally {
  for (const name of configNames) {
    const value = originals.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}
