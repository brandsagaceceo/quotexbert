import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let failure: "provider" | "release" | "settlement" = "provider";
let releases = 0;
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: "contractor", clerkUserId: "clerk" } }) });
mock("@/lib/credit-flags", { isContractorAiCreditSpendingEnabled: () => true, isUniversalAiCreditFallbackEnabled: () => false });
mock("@/lib/contractor-autopilot/flags", { isContractorAutoPilotDatabaseReady: () => false });
mock("@/lib/ai-usage-budget", { reserveGlobalAiRequest: async () => true });
mock("@/lib/openai-client", {
  OPENAI_MODELS: { homeownerAssistant: "test-model" }, isAiFeatureEnabled: () => true,
  getOpenAIClient: () => ({ responses: { create: async () => {
    if (failure !== "settlement") throw new Error("provider failed");
    return {
      output_text: JSON.stringify({ reply: "Draft", followUpQuestions: [], jobDraft: null }),
      usage: { input_tokens: 10, output_tokens: 10 },
    };
  } } }),
});
mock("@/lib/ai-credit-meter", {
  CONTRACTOR_ASSISTANT_MAX_OUTPUT_TOKENS: 1400,
  getAiCreditMeterConfig: () => ({ maxInputTokens: 10000, dailyCreditLimit: 100, monthlyCreditLimit: 100 }),
  estimateInputTokenUpperBound: () => 100, calculateReservedAiCredits: () => 3,
  calculateActualAiCredits: () => 2, calculateProviderCostUsdMicros: () => BigInt(10),
  isValidAiCreditRequestId: () => true,
  reserveContractorAiCredits: async () => ({ status: "reserved", reservation: { totalCredits: 3 } }),
  releaseContractorAiCredits: async () => { releases++; if (failure === "release") throw new Error("release failed"); },
  settleContractorAiCredits: async () => { throw new Error("settlement unknown"); },
});
mock("@/lib/prisma", { prisma: {
  user: { findFirst: async () => ({ role: "contractor", isActive: true }) },
  $transaction: async (run: (tx: object) => Promise<unknown>) => run({
    analytics: { count: async () => 0, create: async () => {} },
  }),
} });
const route = require("../app/api/ai/assistant/route") as typeof import("../app/api/ai/assistant/route");
const { NextRequest } = require("next/server") as typeof import("next/server");
function request() {
  return new NextRequest("http://localhost/api/ai/assistant", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId: "request", approvedMaxCredits: 3, messages: [{ role: "user", content: "Draft a quote" }], photos: [] }),
  });
}
async function main() {
  process.env.QUOTEXBERT_AI_ENABLED = "true";
  let response = await route.POST(request());
  assert.equal(response.status, 503);
  assert.equal(releases, 1);
  failure = "release";
  response = await route.POST(request());
  assert.match((await response.json()).error, /restoration could not be confirmed.*support/i);
  failure = "settlement";
  response = await route.POST(request());
  assert.match((await response.json()).error, /credit history/i);
  assert.equal(releases, 3);
  console.log("Assistant reports failed refunds and uncertain settlements honestly");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
