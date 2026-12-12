import assert from "node:assert/strict";
import {
  requiresAdvancedContractorAssistantModel,
  selectContractorAssistantModel,
} from "@/lib/contractor-ai-model-routing";
import { OPENAI_MODELS } from "@/lib/openai-client";

const meterVariables = [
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
  "AI_PREPAID_ALTERNATE_METER_MODEL",
  "AI_PREPAID_ALTERNATE_INPUT_CREDITS_PER_MILLION",
  "AI_PREPAID_ALTERNATE_CACHED_INPUT_CREDITS_PER_MILLION",
  "AI_PREPAID_ALTERNATE_OUTPUT_CREDITS_PER_MILLION",
  "AI_PREPAID_ALTERNATE_INPUT_COST_USD_MICROS_PER_MILLION",
  "AI_PREPAID_ALTERNATE_CACHED_INPUT_COST_USD_MICROS_PER_MILLION",
  "AI_PREPAID_ALTERNATE_OUTPUT_COST_USD_MICROS_PER_MILLION",
] as const;
const originals = new Map(
  meterVariables.map((name) => [name, process.env[name]]),
);

function configureModelMeters() {
  Object.assign(process.env, {
    AI_PREPAID_METER_MODEL: OPENAI_MODELS.homeownerAssistant,
    AI_PREPAID_INPUT_CREDITS_PER_MILLION: "1000",
    AI_PREPAID_CACHED_INPUT_CREDITS_PER_MILLION: "500",
    AI_PREPAID_OUTPUT_CREDITS_PER_MILLION: "2000",
    AI_PREPAID_INPUT_COST_USD_MICROS_PER_MILLION: "10000000",
    AI_PREPAID_CACHED_INPUT_COST_USD_MICROS_PER_MILLION: "5000000",
    AI_PREPAID_OUTPUT_COST_USD_MICROS_PER_MILLION: "20000000",
    AI_PREPAID_DAILY_CREDIT_LIMIT: "12000",
    AI_PREPAID_MONTHLY_CREDIT_LIMIT: "50000",
    AI_PREPAID_MAX_INPUT_TOKENS: "40000",
    AI_PREPAID_ALTERNATE_METER_MODEL: OPENAI_MODELS.costEffective,
    AI_PREPAID_ALTERNATE_INPUT_CREDITS_PER_MILLION: "100",
    AI_PREPAID_ALTERNATE_CACHED_INPUT_CREDITS_PER_MILLION: "50",
    AI_PREPAID_ALTERNATE_OUTPUT_CREDITS_PER_MILLION: "200",
    AI_PREPAID_ALTERNATE_INPUT_COST_USD_MICROS_PER_MILLION: "1000000",
    AI_PREPAID_ALTERNATE_CACHED_INPUT_COST_USD_MICROS_PER_MILLION: "500000",
    AI_PREPAID_ALTERNATE_OUTPUT_COST_USD_MICROS_PER_MILLION: "2000000",
  });
}

try {
  for (const name of meterVariables) delete process.env[name];
  configureModelMeters();
  const routine = selectContractorAssistantModel({
    latestMessage: "How do I update my contractor profile?",
    photoCount: 0,
    contractorQuoteId: null,
  });
  assert.equal(routine.model, OPENAI_MODELS.costEffective);
  assert.equal(routine.tier, "economical");
  assert.equal(routine.meterConfig?.model, routine.model);

  const complex = selectContractorAssistantModel({
    latestMessage: "Do I need a permit for this load-bearing wall?",
    photoCount: 0,
    contractorQuoteId: null,
  });
  assert.equal(complex.model, OPENAI_MODELS.homeownerAssistant);
  assert.equal(complex.tier, "advanced");
  assert.equal(
    requiresAdvancedContractorAssistantModel({
      latestMessage: "Please review this project",
      photoCount: 1,
      contractorQuoteId: null,
    }),
    true,
  );

  process.env.AI_PREPAID_ALTERNATE_INPUT_COST_USD_MICROS_PER_MILLION =
    "50000000";
  process.env.AI_PREPAID_ALTERNATE_OUTPUT_COST_USD_MICROS_PER_MILLION =
    "50000000";
  assert.equal(
    selectContractorAssistantModel({
      latestMessage: "How do I update my contractor profile?",
      photoCount: 0,
      contractorQuoteId: null,
    }).model,
    OPENAI_MODELS.homeownerAssistant,
    "routine tasks should use the configured model with the lower provider rate",
  );

  delete process.env.AI_PREPAID_METER_MODEL;
  assert.equal(
    selectContractorAssistantModel({
      latestMessage: "Do I need a permit for this load-bearing wall?",
      photoCount: 0,
      contractorQuoteId: null,
    }).meterConfig,
    null,
    "complex tasks must not silently downgrade when advanced-model metering is unavailable",
  );
  console.log("Contractor assistant model routing tests passed");
} finally {
  for (const name of meterVariables) {
    const value = originals.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}
