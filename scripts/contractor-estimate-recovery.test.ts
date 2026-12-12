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

let failure: "provider" | "settlement" | "release" = "provider";
let releases = 0;
let transactions = 0;
let failedTasks = 0;
const taskId = "550e8400-e29b-41d4-a716-446655440000";
const settings = { settingsRevision: 1, allowUniversalCreditFallback: false, dailyCreditLimit: null, monthlyCreditLimit: null };
const tx = {
  contractorAutoPilotSettings: { findUnique: async () => settings },
  conversationMessage: { findFirst: async () => ({ id: "message" }) },
  conversation: { findFirst: async () => ({ job: { id: "job", isSeeded: false, status: "open", category: "kitchen" } }) },
  contractorProfile: { findUnique: async () => ({ isActive: true, categories: "[]", trade: "kitchen" }) },
  user: { findUnique: async () => ({ role: "contractor", isActive: true }) },
  contractorAiTaskApproval: { updateMany: async () => ({ count: 1 }) },
};
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: "contractor", role: "contractor", isActive: true }) },
  contractorAutoPilotSettings: tx.contractorAutoPilotSettings,
  contractorAiTaskApproval: {
    findFirst: async () => ({
      taskId, contractorId: "contractor", conversationId: "conversation", status: "pending",
      expiresAt: new Date(Date.now() + 60000), settingsRevision: 1, model: "model", maxCredits: 10, maxOutputTokens: 900,
      requestSnapshot: { lastMessageId: "message", job: { id: "job", title: "Kitchen", description: "Work", category: "kitchen" }, hourlyRateCents: 10000, minimumCalloutFeeCents: null, input: [{ role: "user", content: "Work" }] },
    }),
    updateMany: async () => { failedTasks++; return { count: 1 }; },
  },
  $transaction: async (run: (transaction: typeof tx) => Promise<unknown>) => {
    transactions++;
    if (transactions === 2) throw new Error("Uncertain database outcome");
    return run(tx);
  },
} });
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: "contractor" } }) });
mock("@/lib/contractor-ai-task-approvals/flags", { isContractorAiTaskApprovalsEnabled: () => true, isContractorAiTaskApprovalsDatabaseReady: () => true });
mock("@/lib/contractor-autopilot/flags", { isContractorAutoPilotDatabaseReady: () => true });
mock("@/lib/credit-flags", {
  isContractorAiCreditSpendingEnabled: () => true,
  isUniversalAiCreditFallbackEnabled: () => false,
  isUniversalAiCreditFallbackDatabaseReady: () => false,
});
mock("@/lib/ai-assistant", { isQuoteXbertAiEnabled: () => true });
mock("@/lib/contractor-autopilot/policy", {
  calculatePreliminaryLaborCostCents: () => 10000,
  isAutoPilotCategoryEligible: () => true,
  parseContractorCategories: () => [],
});
mock("@/lib/ai-usage-budget", { reserveGlobalAiRequest: async () => true });
mock("@/lib/openai-client", {
  OPENAI_MODELS: { homeownerAssistant: "model" },
  getOpenAIClient: () => ({ responses: { create: async () => {
    if (failure === "provider" || failure === "release") throw new Error("Provider unavailable");
    return { output_text: JSON.stringify({ scope: "Work", estimatedLaborHours: 1, confidence: 0.8, materials: [] }), usage: { input_tokens: 100, output_tokens: 20 } };
  } } }),
});
mock("@/lib/ai-credit-meter", {
  getAiCreditMeterConfig: () => ({ model: "model", dailyCreditLimit: 100, monthlyCreditLimit: 100 }),
  estimateInputTokenUpperBound: () => 100,
  calculateReservedAiCredits: () => 10,
  calculateActualAiCredits: () => 4,
  calculateProviderCostUsdMicros: () => BigInt(100),
  reserveContractorAiCredits: async () => ({ status: "reserved", reservation: { operationId: "operation" } }),
  releaseContractorAiCredits: async () => { releases++; if (failure === "release") throw new Error("Refund unavailable"); },
});
const route = require("../app/api/contractor/ai-task-approvals/route") as typeof import("../app/api/contractor/ai-task-approvals/route");
const { NextRequest } = require("next/server") as typeof import("next/server");
const request = () => new NextRequest("http://localhost", { method: "POST", body: JSON.stringify({ action: "approve", taskId, conversationId: "conversation" }) });

async function main() {
  let response = await route.POST(request());
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /reserved credits were returned/);
  assert.equal(releases, 1);
  assert.equal(failedTasks, 1);
  transactions = 0;
  failure = "settlement";
  response = await route.POST(request());
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /could not be confirmed.*credit history/);
  assert.equal(releases, 2);
  transactions = 0;
  failure = "release";
  response = await route.POST(request());
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /credit restoration could not be confirmed/);
  assert.equal(releases, 3);
  console.log("Estimate failures distinguish restored and uncertain credits");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
