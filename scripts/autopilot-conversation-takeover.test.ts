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

let actor = "contractor-1";
let role = "contractor";
let paused: boolean | null = null;
let createdRuns = 0;
const pauseStore = {
  findUnique: async () => paused === null ? null : { paused },
  upsert: async ({ create, update }: { create: { paused: boolean }; update: { paused?: boolean; revision: { increment: number } } }) => {
    assert.equal(update.revision.increment, 1);
    paused = paused === null ? create.paused : update.paused ?? paused;
    return { paused };
  },
};
const tx = {
  contractorAutoPilotConversationPause: pauseStore,
  conversation: { findFirst: async ({ where }: { where: { id: string; contractorId: string; job: { isSeeded: boolean } } }) =>
    where.id === "owned" && where.contractorId === "contractor-1" && where.job.isSeeded === false ? { id: "owned" } : null },
};
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/contractor-autopilot/flags", { isContractorAutoPilotDatabaseReady: () => true, isContractorAutoPilotEnabled: () => true });
mock("@/lib/credit-flags", { isContractorAiCreditSpendingEnabled: () => true, isUniversalAiCreditFallbackEnabled: () => false });
mock("@/lib/ai-assistant", { isQuoteXbertAiEnabled: () => true });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: actor, role, isActive: true }) },
  conversation: tx.conversation,
  contractorAutoPilotConversationPause: pauseStore,
  contractorAutoPilotSettings: { findUnique: async () => ({ enabled: true, autoReplyEnabled: true }) },
  contractorAutoPilotRun: { create: async () => { createdRuns++; throw new Error("PAUSED_RUN_MUST_NOT_START"); } },
  conversationMessage: { findFirst: async () => ({
    id: "message", conversationId: "owned", type: "text", senderRole: "homeowner", receiverRole: "contractor",
    senderId: "homeowner", receiverId: "contractor-1",
    conversation: { id: "owned", homeownerId: "homeowner", contractorId: "contractor-1", status: "active",
      job: { homeownerId: "homeowner", isSeeded: false, status: "open" } },
  }) },
  $transaction: async (run: (transaction: typeof tx) => Promise<unknown>, options: { isolationLevel: string }) => {
    assert.equal(options.isolationLevel, "Serializable");
    return run(tx);
  },
} });
const route = require("../app/api/conversations/[id]/autopilot-pause/route") as typeof import("../app/api/conversations/[id]/autopilot-pause/route");
const pausePolicy = require("../lib/contractor-autopilot/conversation-pause") as typeof import("../lib/contractor-autopilot/conversation-pause");
const runner = require("../lib/contractor-autopilot/runner") as typeof import("../lib/contractor-autopilot/runner");
const prismaMock = (require("../lib/prisma") as typeof import("../lib/prisma")).prisma;
const params = { params: Promise.resolve({ id: "owned" }) };
const put = (value: unknown) => new Request("http://localhost", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(value) });

async function main() {
  process.env.VERCEL_ENV = "preview";
  delete process.env.CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_ENABLED;
  assert.equal((await route.GET(new Request("http://localhost"), params)).status, 503);
  process.env.CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_ENABLED = "true";
  process.env.CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_PREVIEW_ENABLED = "true";
  role = "homeowner";
  assert.equal((await route.GET(new Request("http://localhost"), params)).status, 403);
  role = "contractor";
  actor = "contractor-2";
  assert.equal((await route.PUT(put({ paused: true }), params)).status, 404);
  actor = "contractor-1";
  assert.equal((await route.PUT(put({ paused: "true" }), params)).status, 400);
  assert.equal((await (await route.GET(new Request("http://localhost"), params)).json()).paused, false);
  assert.equal((await route.PUT(put({ paused: true }), params)).status, 200);
  assert.equal((await (await route.GET(new Request("http://localhost"), params)).json()).paused, true);
  await runner.processContractorAutoPilotMessage({ conversationId: "owned", inboundMessageId: "message" });
  assert.equal(createdRuns, 0);
  assert.equal(await pausePolicy.lockAutoPilotConversation(prismaMock, "owned", "contractor-1"), true);
  assert.equal((await route.PUT(put({ paused: false }), params)).status, 200);
  assert.equal(await pausePolicy.lockAutoPilotConversation(prismaMock, "owned", "contractor-1"), false);
  console.log("Conversation takeover gates, ownership and AutoPilot pause checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
