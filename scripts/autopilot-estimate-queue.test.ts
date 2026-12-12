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

let queueEnabled = true;
let paused = false;
let reservations = 0;
let releases = 0;
let providerCalls = 0;
let pauseDuringProvider = false;
let providerSucceeds = false;
let materialRatesEnabled = false;
let providerMaterials: Array<{ rateId: string; quantity: number }> = [];
let quoteCreateArgs: Record<string, unknown> | null = null;
let task: Record<string, unknown> | null = null;
const configuredMaterialRates = [
  { id: "rate-1", label: "Tile", unit: "box", unitPriceCents: 2500 },
];
const settings = {
  enabled: true, preliminaryQuoteDraftsEnabled: true, settingsRevision: 7,
  hourlyRateCents: 10000, minimumCalloutFeeCents: null,
  allowUniversalCreditFallback: false, dailyCreditLimit: 100, monthlyCreditLimit: 300,
};
const taskStore = {
  findFirst: async ({ where }: { where: Record<string, unknown> }) => {
    if (!task) return null;
    return where.taskId ? task : task.status === "pending" && task.expiresAt instanceof Date && task.expiresAt > new Date() ? task : null;
  },
  findUnique: async ({ where }: { where: { requestKey: string } }) =>
    task?.requestKey === where.requestKey ? task : null,
  create: async ({ data }: { data: Record<string, unknown> }) => { task = { ...data, quote: null }; return task; },
  updateMany: async ({ data }: { data: Record<string, unknown> }) => {
    if (task) Object.assign(task, data);
    return { count: 1 };
  },
  update: async ({ data }: { data: Record<string, unknown> }) => {
    if (task) Object.assign(task, data);
    return task;
  },
};
const tx = {
  user: { findUnique: async () => ({ id: "contractor", role: "contractor", isActive: true }) },
  conversation: { findFirst: async () => ({
    jobId: "job",
    id: "conversation", job: { id: "job", title: "Kitchen", description: "Work", category: "kitchen", isSeeded: false, status: "open" },
    messages: [{ id: "message", senderRole: "homeowner", content: "Work", type: "text" }],
  }) },
  conversationMessage: { findFirst: async () => ({ id: "message" }) },
  contractorAutoPilotSettings: { findUnique: async () => settings },
  contractorAutoPilotMaterialRate: {
    findMany: async () => configuredMaterialRates,
  },
  contractorProfile: { findUnique: async () => ({ isActive: true, companyName: "Builder", categories: "[]", trade: "kitchen" }) },
  contractorAutoPilotConversationPause: {
    findUnique: async () => ({ paused }),
    upsert: async () => ({ paused }),
  },
  contractorAiTaskApproval: taskStore,
  quote: {
    create: async ({ data }: { data: Record<string, unknown> }) => {
      quoteCreateArgs = data;
      const items =
        (data.items as { create?: Array<Record<string, unknown>> } | undefined)
          ?.create ?? [];
      return {
        id: "quote-1",
        title: data.title,
        totalCost: data.totalCost,
        laborCost: data.laborCost,
        materialCost: data.materialCost,
        scope: data.scope,
        items: items.map((item, index) => ({ id: `item-${index}`, ...item })),
      };
    },
  },
  aiCreditWallet: { findUnique: async () => ({ balanceCredits: 100 }) },
};
mock("@/lib/prisma", { prisma: { ...tx, $transaction: async (run: (transaction: typeof tx) => Promise<unknown>) => run(tx) } });
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: "contractor" } }) });
mock("@/lib/ai-assistant", { isQuoteXbertAiEnabled: () => true, buildAssistantSystemPrompt: () => "system" });
mock("@/lib/contractor-autopilot/flags", {
  isContractorAutoPilotDatabaseReady: () => true,
  isContractorMaterialRatesEnabled: () => materialRatesEnabled,
});
mock("@/lib/contractor-autopilot/estimate-queue", { isAutoPilotEstimateQueueEnabled: () => queueEnabled });
mock("@/lib/contractor-ai-task-approvals/flags", { isContractorAiTaskApprovalsEnabled: () => true, isContractorAiTaskApprovalsDatabaseReady: () => true });
mock("@/lib/credit-flags", {
  isContractorAiCreditSpendingEnabled: () => true,
  isUniversalAiCreditFallbackEnabled: () => false,
  isUniversalAiCreditFallbackDatabaseReady: () => false,
});
mock("@/lib/contractor-autopilot/policy", {
  isAutoPilotCategoryEligible: () => true, parseContractorCategories: () => [],
  calculatePreliminaryLaborCostCents: () => 10000,
});
mock("@/lib/ai-usage-budget", { reserveGlobalAiRequest: async () => true });
mock("@/lib/openai-client", {
  OPENAI_MODELS: { homeownerAssistant: "model" },
  getOpenAIClient: () => ({ responses: { create: async () => {
    providerCalls++;
    if (!providerSucceeds) throw new Error("provider failure");
    if (pauseDuringProvider) paused = true;
    return { output_text: JSON.stringify({ scope: "Work", estimatedLaborHours: 1, confidence: 0.8, materials: providerMaterials }), usage: { input_tokens: 100, output_tokens: 20 } };
  } } }),
});
mock("@/lib/ai-credit-meter", {
  getAiCreditMeterConfig: () => ({ model: "model", dailyCreditLimit: 100, monthlyCreditLimit: 300 }),
  estimateInputTokenUpperBound: () => 100,
  calculateReservedAiCredits: () => 10,
  calculateActualAiCredits: () => 4,
  calculateProviderCostUsdMicros: () => BigInt(100),
  getContractorAiCreditSummary: async () => ({ dailyCreditLimit: 100, monthlyCreditLimit: 300, dailySpentCredits: 0, monthlySpentCredits: 0 }),
  reserveContractorAiCredits: async () => { reservations++; return { status: "reserved", reservation: { operationId: "operation" } }; },
  releaseContractorAiCredits: async () => { releases++; },
  settleContractorAiCredits: async () => ({ includedAiCreditsCharged: false }),
});
const server = require("../lib/contractor-ai-task-approvals/server") as typeof import("../lib/contractor-ai-task-approvals/server");
const { NextRequest } = require("next/server") as typeof import("next/server");
const requestApproval = () => server.requestEstimate("contractor", "conversation", { expectedLastMessageId: "message", settingsRevision: 7 });

async function main() {
  queueEnabled = false;
  assert.equal((await requestApproval()).status, 409);
  queueEnabled = true;
  paused = true;
  assert.equal((await requestApproval()).status, 409);
  paused = false;
  assert.equal((await server.requestEstimate("contractor", "conversation", { expectedLastMessageId: "stale", settingsRevision: 7 })).status, 409);
  const created = await requestApproval();
  assert.equal(created.status, 200);
  const result = await created.json();
  assert.equal(result.task.requestSnapshot.autoPilotOrigin, true);
  assert.equal(reservations, 0);
  assert.equal(providerCalls, 0);
  assert.equal((await requestApproval()).status, 200);
  const approve = () => server.POST(new NextRequest("http://localhost", {
    method: "POST", body: JSON.stringify({ action: "approve", conversationId: "conversation", taskId: result.task.taskId }),
  }));
  paused = true;
  assert.equal((await approve()).status, 409);
  assert.equal(reservations, 0);
  paused = false;
  assert.equal((await approve()).status, 503);
  assert.equal(reservations, 1);
  assert.equal(providerCalls, 1);
  assert.equal(releases, 1);
  providerSucceeds = true;
  pauseDuringProvider = true;
  const second = await (await requestApproval()).json();
  const pendingId = second.task.taskId;
  assert.notEqual(pendingId, result.task.taskId, "a failed approval can be retried with a fresh task");
  const secondApproval = await server.POST(new NextRequest("http://localhost", {
    method: "POST", body: JSON.stringify({ action: "approve", conversationId: "conversation", taskId: pendingId }),
  }));
  assert.equal(secondApproval.status, 503);
  assert.equal(providerCalls, 2);
  assert.equal(releases, 2);
  pauseDuringProvider = false;
  paused = false;
  materialRatesEnabled = true;
  providerMaterials = [{ rateId: "rate-1", quantity: 2 }];
  const manualTaskResponse = await server.requestEstimate("contractor", "conversation");
  assert.equal(manualTaskResponse.status, 200);
  const manualTask = await manualTaskResponse.json();
  assert.deepEqual(manualTask.task.requestSnapshot.materialRates, configuredMaterialRates);
  const reservationsBeforeGate = reservations;
  materialRatesEnabled = false;
  const gatedApproval = await server.POST(new NextRequest("http://localhost", {
    method: "POST",
    body: JSON.stringify({
      action: "approve",
      conversationId: "conversation",
      taskId: manualTask.task.taskId,
    }),
  }));
  assert.equal(gatedApproval.status, 409);
  assert.equal(reservations, reservationsBeforeGate);
  materialRatesEnabled = true;
  const approved = await server.POST(new NextRequest("http://localhost", {
    method: "POST",
    body: JSON.stringify({
      action: "approve",
      conversationId: "conversation",
      taskId: manualTask.task.taskId,
    }),
  }));
  assert.equal(approved.status, 200);
  const approvedBody = await approved.json();
  assert.equal(approvedBody.quote.totalCost, 150);
  assert.equal(approvedBody.quote.laborCost, 100);
  assert.equal(approvedBody.quote.materialCost, 50);
  assert.equal(quoteCreateArgs?.status, "draft");
  assert.deepEqual(
    (quoteCreateArgs?.items as { create: Array<Record<string, unknown>> }).create,
    [{
      category: "materials",
      description: "Tile (box)",
      quantity: 2,
      unitPrice: 25,
      totalPrice: 50,
      notes: "Contractor-configured rate; review quantity and price before sharing.",
    }],
  );
  console.log("AutoPilot estimate queue requires opt-in, takeover checks and per-task approval");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
