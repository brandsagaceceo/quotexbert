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
const rows = new Map<string, string[]>();
let handoff = "";
let messageReads = 0;
const store = {
  findUnique: async ({ where }: { where: { contractorId: string } }) =>
    rows.has(where.contractorId) ? { cities: rows.get(where.contractorId) } : null,
  upsert: async ({ where, create, update }: { where: { contractorId: string }; create: { cities: string[] }; update: { cities: string[]; revision: { increment: number } } }) => {
    assert.equal(update.revision.increment, 1);
    rows.set(where.contractorId, rows.has(where.contractorId) ? update.cities : create.cities);
  },
};
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/contractor-autopilot/flags", { isContractorAutoPilotDatabaseReady: () => true, isContractorAutoPilotEnabled: () => true });
mock("@/lib/credit-flags", { isContractorAiCreditSpendingEnabled: () => true, isUniversalAiCreditFallbackEnabled: () => false });
mock("@/lib/ai-assistant", { isQuoteXbertAiEnabled: () => true });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: actor, role, isActive: true, notifyMessageInApp: false }) },
  contractorAutoPilotServiceArea: store,
  contractorAutoPilotSettings: { findUnique: async () => ({ enabled: true, autoReplyEnabled: true }) },
  contractorAutoPilotRun: {
    create: async () => ({ id: "run", requestId: "123e4567-e89b-42d3-a456-426614174000" }),
    count: async () => 0,
    update: async ({ data }: { data: { status: string; handoffReason: string } }) => { assert.equal(data.status, "handoff"); handoff = data.handoffReason; },
  },
  contractorProfile: { findUnique: async () => ({ isActive: true, companyName: "Contractor", categories: "[]", trade: "general", city: "Toronto", serviceRadiusKm: 25 }) },
  conversationMessage: { findFirst: async () => {
    messageReads++;
    if (messageReads > 1) return { id: "message" };
    return { id: "message", conversationId: "owned", type: "text", senderRole: "homeowner", receiverRole: "contractor",
      senderId: "homeowner", receiverId: "contractor-1",
      conversation: { id: "owned", homeownerId: "homeowner", contractorId: "contractor-1", status: "active",
        job: { homeownerId: "homeowner", isSeeded: false, status: "open", city: "Ottawa", province: "ON" } },
    };
  } },
} });
const route = require("../app/api/contractor/autopilot/service-area/route") as typeof import("../app/api/contractor/autopilot/service-area/route");
const policy = require("../lib/contractor-autopilot/service-area") as typeof import("../lib/contractor-autopilot/service-area");
const runner = require("../lib/contractor-autopilot/runner") as typeof import("../lib/contractor-autopilot/runner");
const put = (cities: unknown) => new Request("http://localhost", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ cities }) });

async function main() {
  process.env.VERCEL_ENV = "preview";
  delete process.env.CONTRACTOR_AUTOPILOT_SERVICE_AREAS_ENABLED;
  assert.equal((await route.GET()).status, 503);
  process.env.CONTRACTOR_AUTOPILOT_SERVICE_AREAS_ENABLED = "true";
  process.env.CONTRACTOR_AUTOPILOT_SERVICE_AREAS_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_AUTOPILOT_SERVICE_AREAS_PREVIEW_ENABLED = "true";
  role = "homeowner";
  assert.equal((await route.GET()).status, 403);
  role = "contractor";
  assert.equal((await route.PUT(put([]))).status, 400);
  assert.equal((await route.PUT(put(["Toronto", " toronto "]))).status, 400);
  assert.equal((await route.PUT(put([" Toronto ", "Mississauga"]))).status, 200);
  assert.deepEqual((await (await route.GET()).json()).cities, ["Toronto", "Mississauga"]);
  actor = "contractor-2";
  assert.deepEqual((await (await route.GET()).json()).cities, []);
  actor = "contractor-1";
  assert.equal(policy.isAutoPilotServiceCityEligible(["Toronto"], " TORONTO ", "Ontario"), true);
  assert.equal(policy.isAutoPilotServiceCityEligible(["Toronto"], "Ottawa", "ON"), false);
  assert.equal(policy.isAutoPilotServiceCityEligible(["Toronto"], "Toronto", null), false);
  assert.equal(policy.isAutoPilotServiceCityEligible(["Toronto"], "Toronto", "QC"), false);
  assert.equal(policy.isAutoPilotServiceCityEligible([], "Toronto", "ON"), false);
  await runner.processContractorAutoPilotMessage({ conversationId: "owned", inboundMessageId: "message" });
  assert.match(handoff, /outside the configured cities or needs manual review/i);
  console.log("AutoPilot service city gates, ownership and qualification checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
