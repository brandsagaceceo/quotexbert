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

let spendingEnabled = false;
let reservations = 0;
let allowanceWrites = 0;
let providerCalls = 0;
let role = "contractor";
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: "contractor", clerkUserId: "clerk" } }) });
mock("@/lib/homeowner-auth", { resolveHomeownerIdentity: async () => ({ success: true, user: { dbUserId: "homeowner" }, homeownerIds: ["homeowner"] }) });
mock("@/lib/credit-flags", {
  isContractorAiCreditSpendingEnabled: () => spendingEnabled,
  isUniversalAiCreditFallbackEnabled: () => false,
});
mock("@/lib/contractor-autopilot/flags", { isContractorAutoPilotDatabaseReady: () => false });
mock("@/lib/openai-client", {
  OPENAI_MODELS: { homeownerAssistant: "test-model" },
  isAiFeatureEnabled: () => true,
  getOpenAIClient: () => ({ responses: { create: () => { providerCalls++; throw new Error("Unexpected provider call"); } } }),
});
mock("@/lib/ai-credit-meter", {
  CONTRACTOR_ASSISTANT_MAX_OUTPUT_TOKENS: 1400,
  getAiCreditMeterConfig: () => ({ maxInputTokens: 10000, dailyCreditLimit: 100, monthlyCreditLimit: 100 }),
  estimateInputTokenUpperBound: () => 100,
  calculateReservedAiCredits: () => 3,
  isValidAiCreditRequestId: () => true,
  reserveContractorAiCredits: async () => { reservations++; return { status: "insufficient_balance", availableCredits: 0 }; },
});
mock("@/lib/prisma", {
  prisma: {
    user: { findFirst: async () => ({ role, isActive: true }) },
    $transaction: async (run: (tx: object) => Promise<unknown>) => run({
      analytics: {
        count: async () => 0,
        create: async () => { allowanceWrites++; },
      },
    }),
  },
});

const route = require("../app/api/ai/assistant/route") as typeof import("../app/api/ai/assistant/route");
const { NextRequest } = require("next/server") as typeof import("next/server");
const request = (approvedMaxCredits?: number, contractorOnly = false) => new NextRequest("http://localhost/api/ai/assistant", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    requestId: "request",
    messages: [{ role: "user", content: "Help with my quote" }],
    photos: [],
    contractorOnly,
    ...(approvedMaxCredits !== undefined ? { approvedMaxCredits } : {}),
  }),
});

async function main() {
  process.env.QUOTEXBERT_AI_ENABLED = "true";
  assert.equal((await route.POST(request())).status, 503);
  spendingEnabled = true;
  const preview = await route.POST(request());
  assert.equal(preview.status, 409);
  assert.deepEqual(await preview.json(), {
    code: "AI_APPROVAL_REQUIRED",
    error: "Review and approve the maximum AI credit charge before continuing.",
    maxCredits: 3,
  });
  assert.equal((await route.POST(request(2))).status, 409);
  assert.equal(reservations, 0);
  assert.equal(allowanceWrites, 0);
  assert.equal(providerCalls, 0);
  assert.equal((await route.POST(request(3))).status, 402);
  assert.equal(reservations, 1);
  assert.equal(allowanceWrites, 1);
  assert.equal(providerCalls, 0);
  role = "homeowner";
  assert.equal((await route.POST(request(undefined, true))).status, 403);
  assert.equal(providerCalls, 0, "contractor-only requests must not use the homeowner path");
  console.log("Contractor assistant requires metering and maximum-charge approval");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
