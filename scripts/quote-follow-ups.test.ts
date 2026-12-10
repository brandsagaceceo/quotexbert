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
let mismatch = false;
let serializationFailure = false;
type FollowUp = { contractorId: string; quoteId: string; dueAt: Date; note: string };
const records = new Map<string, FollowUp>();
const key = (contractorId: string, quoteId: string) => `${contractorId}:${quoteId}`;
const database = {
  user: { findUnique: async () => ({ id: actor, role: "contractor", isActive: true }) },
  quote: { findFirst: async ({ where }: { where: { id: string; contractorId: string; job: { isSeeded: boolean }; conversation: { contractorId: string } } }) => {
    assert.equal(where.job.isSeeded, false);
    assert.equal(where.conversation.contractorId, where.contractorId);
    if (where.id !== "quote-1" || where.contractorId !== "contractor-1") return null;
    return { jobId: "job", conversation: { jobId: mismatch ? "other-job" : "job" } };
  } },
  contractorQuoteFollowUp: {
    findUnique: async ({ where }: { where: { contractorId_quoteId: { contractorId: string; quoteId: string } } }) =>
      records.get(key(where.contractorId_quoteId.contractorId, where.contractorId_quoteId.quoteId)) ?? null,
    upsert: async ({ create, update }: { create: FollowUp; update: Pick<FollowUp, "dueAt" | "note"> }) => {
      const id = key(create.contractorId, create.quoteId);
      records.set(id, records.has(id) ? { ...create, ...update } : create);
      return {};
    },
    deleteMany: async ({ where }: { where: { contractorId: string; quoteId: string } }) =>
      ({ count: records.delete(key(where.contractorId, where.quoteId)) ? 1 : 0 }),
    findMany: async ({ where, take }: { where: { contractorId: string; dueAt: { lte: Date }; quote: { contractorId: string; job: { isSeeded: boolean }; conversation: { contractorId: string } } }; take: number }) => {
      assert.equal(where.quote.contractorId, actor);
      assert.equal(where.quote.conversation.contractorId, actor);
      assert.equal(where.quote.job.isSeeded, false);
      assert.equal(take, 21);
      return [...records.values()].filter((item) => item.contractorId === where.contractorId && item.dueAt <= where.dueAt.lte)
        .map((item) => ({
          quoteId: item.quoteId, dueAt: item.dueAt,
          quote: { title: "Quote", status: "sent", jobId: "job", job: { title: "Kitchen" }, conversation: { jobId: mismatch ? "other" : "job" } },
        }));
    },
  },
};
mock("@/lib/server-auth", { resolveAuthUser: async () => ({ user: { dbUserId: actor } }) });
mock("@/lib/prisma", { prisma: { ...database, $transaction: async (run: (tx: typeof database) => Promise<unknown>, options: { isolationLevel: string }) => {
  assert.equal(options.isolationLevel, "Serializable");
  if (serializationFailure) throw Object.assign(new Error("conflict"), { code: "P2034" });
  return run(database);
} } });
const individual = require("../app/api/quotes/[id]/follow-up/route") as typeof import("../app/api/quotes/[id]/follow-up/route");
const queue = require("../app/api/contractor/quote-follow-ups/route") as typeof import("../app/api/contractor/quote-follow-ups/route");
const params = { params: Promise.resolve({ id: "quote-1" }) };
const input = { dueAt: "2020-03-01T10:00:00.000Z", note: "Call customer" };
const request = (body: object) => new Request("http://localhost/follow-up", { method: "PUT", body: JSON.stringify(body) });
const get = () => new Request("http://localhost/follow-up");

async function main() {
  process.env.VERCEL_ENV = "preview";
  process.env.CONTRACTOR_CRM_ENABLED = "true";
  process.env.CONTRACTOR_CRM_DATABASE_READY = "true";
  process.env.QUOTEXBERT_PREVIEW_ISOLATED = "true";
  process.env.CONTRACTOR_CRM_PREVIEW_ENABLED = "true";
  delete process.env.CONTRACTOR_QUOTE_FOLLOWUPS_ENABLED;
  assert.equal((await individual.GET(get(), params)).status, 503);
  process.env.CONTRACTOR_QUOTE_FOLLOWUPS_ENABLED = "true";
  assert.equal((await queue.GET()).status, 503);
  process.env.CONTRACTOR_QUOTE_FOLLOWUPS_DATABASE_READY = "true";
  assert.equal((await individual.PUT(request({ ...input, dueAt: "2026-02-30T00:00:00.000Z" }), params)).status, 400);
  mismatch = true;
  assert.equal((await individual.PUT(request(input), params)).status, 404);
  mismatch = false;
  actor = "contractor-2";
  assert.equal((await individual.PUT(request(input), params)).status, 404);
  actor = "contractor-1";
  serializationFailure = true;
  assert.equal((await individual.PUT(request(input), params)).status, 409);
  serializationFailure = false;
  assert.equal((await individual.PUT(request(input), params)).status, 200);
  assert.equal((await individual.PUT(request({ ...input, note: "Updated" }), params)).status, 200);
  assert.equal(records.size, 1);
  const detail = await individual.GET(get(), params);
  assert.equal(detail.headers.get("cache-control"), "private, no-store");
  assert.equal((await detail.json()).followUp.note, "Updated");
  const list = await queue.GET();
  assert.equal(list.headers.get("cache-control"), "private, no-store");
  assert.equal((await list.json()).followUps[0].quoteId, "quote-1");
  actor = "contractor-2";
  assert.equal((await (await queue.GET()).json()).followUps.length, 0);
  assert.equal((await individual.DELETE(get(), params)).status, 404);
  actor = "contractor-1";
  assert.equal((await individual.DELETE(get(), params)).status, 200);
  assert.equal(records.size, 0);
  console.log("Quote follow-up gates, scope, date validation and queue checks passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
