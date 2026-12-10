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
let assigned = true;
let serializationFailure = false;
let selected: string | null = null;
const quote = { id: "quote-1", title: "Kitchen", status: "draft", version: 1, totalCost: 500, jobId: "job-1", contractorId: "contractor-1", conversation: { jobId: "job-1", contractorId: "contractor-1" } };
const tx = {
  lead: { findFirst: async () => assigned && actor === "contractor-1" ? { id: "job-1" } : null },
  quote: { findFirst: async ({ where }: { where: { id: string; jobId: string; contractorId: string; conversation: { jobId: string; contractorId: string } } }) =>
    where.id === quote.id && where.jobId === quote.jobId && where.contractorId === quote.contractorId &&
      where.conversation.jobId === quote.conversation.jobId && where.conversation.contractorId === quote.conversation.contractorId ? { id: quote.id } : null },
  contractorJobFinanceQuote: {
    upsert: async ({ create }: { create: { quoteId: string } }) => { selected = create.quoteId; },
    deleteMany: async () => { selected = null; },
  },
};
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: {
  user: { findUnique: async () => ({ id: actor, role: "contractor", isActive: true }) },
  lead: tx.lead,
  contractorJobFinanceQuote: { findUnique: async () => selected ? { quote } : null },
  $transaction: async (run: (transaction: typeof tx) => Promise<unknown>, options: { isolationLevel: string }) => {
    assert.equal(options.isolationLevel, "Serializable");
    if (serializationFailure) throw Object.assign(new Error("conflict"), { code: "P2034" });
    return run(tx);
  },
} });
const route = require("../app/api/contractor/jobs/[id]/finances/quote/route") as typeof import("../app/api/contractor/jobs/[id]/finances/quote/route");
const params = { params: Promise.resolve({ id: "job-1" }) };
const put = (quoteId: unknown) => new Request("http://localhost", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ quoteId }) });

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.CONTRACTOR_FINANCES_ENABLED = "true";
  process.env.CONTRACTOR_FINANCES_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_FINANCES_PREVIEW_ENABLED = "true";
  delete process.env.CONTRACTOR_FINANCE_QUOTES_ENABLED;
  assert.equal((await route.GET(new Request("http://localhost"), params)).status, 503);
  process.env.CONTRACTOR_FINANCE_QUOTES_ENABLED = "true";
  process.env.CONTRACTOR_FINANCE_QUOTES_DATABASE_READY = "true";
  assert.equal((await route.PUT(put("other"), params)).status, 404);
  assert.equal((await route.PUT(put(""), params)).status, 400);
  assert.equal((await route.PUT(put("quote-1"), params)).status, 200);
  assert.equal((await (await route.GET(new Request("http://localhost"), params)).json()).quote.totalCost, 500);
  actor = "contractor-2";
  assert.equal((await route.GET(new Request("http://localhost"), params)).status, 404);
  assert.equal((await route.PUT(put("quote-1"), params)).status, 404);
  actor = "contractor-1";
  quote.conversation.jobId = "other";
  assert.equal((await route.PUT(put("quote-1"), params)).status, 404);
  quote.conversation.jobId = "job-1";
  serializationFailure = true;
  assert.equal((await route.PUT(put(null), params)).status, 409);
  serializationFailure = false;
  assigned = false;
  assert.equal((await route.PUT(put(null), params)).status, 404);
  assigned = true;
  assert.equal((await route.PUT(put(null), params)).status, 200);
  assert.equal((await (await route.GET(new Request("http://localhost"), params)).json()).quote, null);
  console.log("Saved planning quote gates, ownership and relationship checks passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
