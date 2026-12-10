import assert from "node:assert/strict";
import { NextRequest } from "next/server";

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let role = "contractor";
let active = true;
let authenticated = true;
let enabled = false;
let calls = 0;
let writes = 0;
const taskId = "00000000-0000-4000-8000-000000000001";
const expires = new Date("2099-12-10T12:00:00Z");
mock("@/lib/server-auth", {
  resolveAuthUser: async () => authenticated
    ? { user: { dbUserId: "contractor" } }
    : { error: "Authentication required.", status: 401 },
});
mock("@/lib/prisma", {
  prisma: {
    user: { findUnique: async () => ({ id: "contractor", role, isActive: active }) },
    contractorAiTaskApproval: {
      findFirst: async ({ where }: { where: { contractorId: string; conversationId: string; taskId: string } }) => {
        assert.equal(where.contractorId, "contractor");
        return where.conversationId === "owned" && where.taskId === taskId
          ? { status: "pending", expiresAt: expires }
          : null;
      },
      updateMany: async () => { writes++; return { count: 1 }; },
      findMany: async ({ where, select, take }: {
        where: { contractorId: string; status: string; expiresAt: { gt: Date }; conversation: { contractorId: string; status: string; job: { isSeeded: boolean; status: { in: string[] } } } };
        select: Record<string, unknown>; take: number;
      }) => {
        calls++;
        assert.equal(where.contractorId, "contractor");
        assert.equal(where.status, "pending");
        assert.ok(where.expiresAt.gt instanceof Date);
        assert.equal(where.conversation.contractorId, "contractor");
        assert.equal(where.conversation.status, "active");
        assert.equal(where.conversation.job.isSeeded, false);
        assert.deepEqual(where.conversation.job.status.in, ["open", "claimed", "reviewing"]);
        assert.equal(take, 10);
        assert.equal(select.requestSnapshot, undefined);
        assert.equal(select.fundingPlan, undefined);
        return [{ taskId: "task", conversationId: "conv", maxCredits: 5, expiresAt: expires, conversation: { job: { title: "Kitchen" } } }];
      },
    },
  },
});
mock("@/lib/contractor-ai-task-approvals/flags", {
  isContractorAiTaskApprovalsEnabled: () => enabled,
  isContractorAiTaskApprovalsDatabaseReady: () => enabled,
});
mock("@/lib/contractor-autopilot/flags", { isContractorAutoPilotDatabaseReady: () => enabled });
mock("@/lib/credit-flags", { isContractorAiCreditSpendingEnabled: () => enabled });
mock("@/lib/ai-assistant", { isQuoteXbertAiEnabled: () => enabled });
const { GET, POST } = require("../app/api/contractor/ai-task-approvals/route") as typeof import("../app/api/contractor/ai-task-approvals/route");
const request = (query: string) => new NextRequest(`http://localhost/api/contractor/ai-task-approvals${query}`);
const decision = (body: object) => new NextRequest("http://localhost/api/contractor/ai-task-approvals", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

async function main() {
  assert.equal((await GET(request("?summary=1"))).status, 503);
  assert.equal(calls, 0);
  enabled = true;
  authenticated = false;
  assert.equal((await GET(request("?summary=1"))).status, 401);
  authenticated = true;
  active = false;
  assert.equal((await GET(request("?summary=1"))).status, 403);
  active = true;
  role = "homeowner";
  assert.equal((await GET(request("?summary=1"))).status, 403);
  assert.equal(calls, 0);
  role = "contractor";
  assert.equal((await GET(request(""))).status, 400);
  const response = await GET(request("?summary=1"));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).tasks, [{
    taskId: "task", conversationId: "conv", jobTitle: "Kitchen",
    maxCredits: 5, expiresAt: expires.toISOString(),
  }]);
  assert.equal(calls, 1);
  assert.equal(writes, 0);
  assert.equal((await POST(decision({ action: "approve", taskId }))).status, 400);
  assert.equal((await POST(decision({ action: "approve", taskId, conversationId: "other" }))).status, 404);
  assert.equal((await POST(decision({ action: "decline", taskId, conversationId: "other" }))).status, 404);
  assert.equal(writes, 0);
  assert.equal((await POST(decision({ action: "decline", taskId, conversationId: "owned" }))).status, 200);
  assert.equal(writes, 1);
  console.log("Contractor approval summary authorization and gating checks passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
