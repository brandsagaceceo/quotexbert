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
let queued = 0;
let missingPricing = false;
let providerCalls = 0;
const settings = {
  enabled: true, autoReplyEnabled: false, preliminaryQuoteDraftsEnabled: true, settingsRevision: 3,
  qualificationQuestionsEnabled: false, profileAnswersEnabled: false, consultationOffersEnabled: false,
  responseTone: "professional", timeZone: "America/Toronto", businessHours: {},
  hourlyRateCents: 10000, minimumCalloutFeeCents: null, allowUniversalCreditFallback: false,
  dailyCreditLimit: 100, monthlyCreditLimit: 300,
};
const profile = {
  isActive: true, companyName: "Builder", trade: "kitchen", bio: "", city: "Toronto",
  serviceRadiusKm: 20, categories: "[]",
};
const job = {
  id: "job", title: "Kitchen", description: "Work", category: "kitchen", city: "Toronto", province: "ON",
  homeownerId: "homeowner", contractorId: "contractor", acceptedById: null, status: "open", isSeeded: false,
};
const conversation = { id: "conversation", homeownerId: "homeowner", contractorId: "contractor", status: "active", job };
const tx = {
  user: { findUnique: async () => ({ role: "contractor", isActive: true, notifyMessageInApp: false }) },
  conversation: { findUnique: async () => conversation },
  conversationMessage: {
    findFirst: async ({ where }: { where: { id?: string } }) => where.id
      ? { id: "message", conversationId: "conversation", type: "text", senderRole: "homeowner", receiverRole: "contractor",
          senderId: "homeowner", receiverId: "contractor", conversation, createdAt: new Date() }
      : { id: "message" },
    findMany: async () => [],
  },
  contractorAutoPilotSettings: { findUnique: async () => settings },
  contractorProfile: { findUnique: async () => profile },
  contractorAutoPilotRun: {
    create: async () => ({ id: "run", requestId: "request" }),
    count: async () => 0,
    update: async () => ({}),
  },
};
mock("@/lib/prisma", { prisma: { ...tx, $transaction: async (run: (transaction: typeof tx) => Promise<unknown>) => run(tx) } });
mock("@/lib/contractor-autopilot/flags", { isContractorAutoPilotEnabled: () => true, isContractorAutoPilotDatabaseReady: () => true });
mock("@/lib/contractor-autopilot/conversation-pause", { areAutoPilotConversationPausesEnabled: () => false });
mock("@/lib/contractor-autopilot/service-area", { areAutoPilotServiceAreasEnabled: () => false });
mock("@/lib/contractor-autopilot/estimate-queue", { isAutoPilotEstimateQueueEnabled: () => queueEnabled });
mock("@/lib/contractor-ai-task-approvals/server", { requestEstimate: async (contractorId: string, conversationId: string, origin: object) => {
  assert.equal(contractorId, "contractor");
  assert.equal(conversationId, "conversation");
  assert.deepEqual(origin, { expectedLastMessageId: "message", settingsRevision: 3 });
  queued++;
  return new Response(null, { status: 200 });
} });
mock("@/lib/ai-assistant", { isQuoteXbertAiEnabled: () => true, buildAssistantSystemPrompt: () => "system" });
mock("@/lib/contractor-autopilot/policy", {
  resolveAutoPilotMode: () => "draft",
  isAutoPilotCategoryEligible: () => true, isAutoPilotReplySafe: () => true,
  isWithinAutoPilotBusinessHours: () => true, parseAutoPilotSchedule: () => ({}),
  parseContractorCategories: () => [],
  parseAutoPilotResponse: () => ({ reply: "Hello", qualificationQuestions: [], handoffRequired: false, quoteDraft: null }),
});
mock("@/lib/credit-flags", { isContractorAiCreditSpendingEnabled: () => true, isUniversalAiCreditFallbackEnabled: () => false });
mock("@/lib/ai-usage-budget", { reserveGlobalAiRequest: async () => true });
mock("@/lib/openai-client", { OPENAI_MODELS: { homeownerAssistant: "model", costEffective: "routine" }, getOpenAIClient: () => ({ responses: {
  create: async (input: { model: string; reasoning?: unknown }) => {
    providerCalls++;
    const routine = process.env.CONTRACTOR_AUTOPILOT_ECONOMICAL_MODEL_ENABLED === "true";
    assert.equal(input.model, routine ? "routine" : "model");
    assert.equal("reasoning" in input, !routine);
    return { output_text: "{}", usage: { input_tokens: 100, output_tokens: 20 } };
  },
} }) });
mock("@/lib/ai-credit-meter", {
  getAiCreditMeterConfig: (model: string) => missingPricing ? null : ({ model, maxInputTokens: 1000, dailyCreditLimit: 100, monthlyCreditLimit: 300, lowBalanceThreshold: null }),
  isValidAiCreditRequestId: () => true, estimateInputTokenUpperBound: () => 100,
  calculateReservedAiCredits: () => 10, calculateActualAiCredits: () => 4, calculateProviderCostUsdMicros: () => BigInt(100),
  reserveContractorAiCredits: async (input: { model: string; config: { model: string } }) => {
    assert.equal(input.model, input.config.model);
    return { status: "reserved", reservation: { totalCredits: 10, items: [] } };
  },
  settleContractorAiCredits: async () => ({ includedAiCreditsCharged: false, balanceCredits: 96, universalBalanceCredits: 0 }),
});
const runner = require("../lib/contractor-autopilot/runner") as typeof import("../lib/contractor-autopilot/runner");

async function main() {
  delete process.env.CONTRACTOR_AUTOPILOT_ECONOMICAL_MODEL_ENABLED;
  await runner.processContractorAutoPilotMessage({ conversationId: "conversation", inboundMessageId: "message" });
  assert.equal(queued, 1);
  queueEnabled = false;
  process.env.CONTRACTOR_AUTOPILOT_ECONOMICAL_MODEL_ENABLED = "true";
  await runner.processContractorAutoPilotMessage({ conversationId: "conversation", inboundMessageId: "message" });
  assert.equal(queued, 1);
  missingPricing = true;
  await runner.processContractorAutoPilotMessage({ conversationId: "conversation", inboundMessageId: "message" });
  assert.equal(providerCalls, 2, "an unpriced model must not be called");
  assert.equal(queued, 1);
  console.log("AutoPilot queues estimate approval only after a successful gated run");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
