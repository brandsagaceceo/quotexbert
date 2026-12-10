import assert from "node:assert/strict";
import test from "node:test";

let admin = false;
let calls = 0;
let query: Record<string, unknown> = {};
const users = Array.from({ length: 26 }, (_, index) => ({
  id: `contractor-${index}`, email: `${index}@example.test`, name: null,
  role: "contractor", isActive: true, subscriptionPlan: null,
  subscriptionStatus: null, subscriptionCurrentPeriodEnd: null,
  subscriptions: Array.from({ length: 51 }, (_, n) => ({ id: `category-${n}` })),
}));
const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(specifier: string, exports: Record<string, unknown>) {
  const filename = require.resolve(specifier);
  const module = new Module(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => admin ? { id: "admin" } : null });
mock("@/lib/prisma", { prisma: {
  user: { findMany: async (args: Record<string, unknown>) => { calls++; query = args; return users; } },
  contractorIntroductoryTrial: { findMany: async () => { calls++; return [{ contractorId: "contractor-0", status: "available", proposedPlanId: "test", trialStart: null, trialEnd: null }]; } },
} });
const { POST } = require("../app/api/admin/revenue/subscribers/route") as { POST: (request: Request) => Promise<Response> };
const request = (body: unknown) => new Request("http://localhost/api/admin/revenue/subscribers", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

test("unauthorized callers cannot read records and errors are never cached", async () => {
  admin = false;
  calls = 0;
  const response = await POST(request({}));
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(calls, 0);
});

test("admin search is bounded and does not query unready trial tables", async () => {
  admin = true;
  calls = 0;
  delete process.env.CONTRACTOR_TRIALS_DATABASE_READY;
  const response = await POST(request({ search: "Contractor@example.test" }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const result = await response.json();
  assert.equal(calls, 1);
  assert.equal(query.take, 26);
  assert.equal(result.subscribers.length, 25);
  assert.equal(result.nextCursor, "contractor-24");
  assert.equal(result.subscribers[0].subscriptions.length, 50);
  assert.equal(result.subscribers[0].subscriptionsTruncated, true);
  assert.equal(result.trialsReady, false);
  assert.match(JSON.stringify(query.where), /Contractor@example.test/);
});

test("trial records are included only after database readiness and invalid input is rejected", async () => {
  process.env.CONTRACTOR_TRIALS_DATABASE_READY = "true";
  calls = 0;
  const response = await POST(request({ cursor: "contractor-1" }));
  const result = await response.json();
  assert.equal(calls, 2);
  assert.equal(result.trialsReady, true);
  assert.equal(result.subscribers[0].introductoryTrial.status, "available");
  assert.deepEqual(query.cursor, { id: "contractor-1" });
  assert.equal((await POST(request({ search: 4 }))).status, 400);
  assert.equal((await POST(request({ cursor: "x".repeat(129) }))).status, 400);
  assert.equal(calls, 2);
});
