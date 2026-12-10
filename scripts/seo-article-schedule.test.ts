import assert from "node:assert/strict";

const moduleConstructor = require("node:module").Module as new (
  id: string,
) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}
let admin: { id: string } | null = null;
let status = "approved";
const approvedAt = new Date("2026-01-01T12:00:00Z");
let events: { action: string; detail: string | null; actorId: string }[] = [];
let updates = 0;
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => admin });
mock("@/lib/prisma", {
  prisma: {
    $transaction: async (run: (tx: object) => Promise<boolean>) =>
      run({
        seoArticle: {
          findUnique: async () => ({ status, approvedAt }),
          updateMany: async ({
            where,
          }: {
            where: { status: string; approvedAt: Date };
          }) => {
            assert.equal(where.status, "approved");
            assert.equal(where.approvedAt, approvedAt);
            updates++;
            return { count: 1 };
          },
        },
        seoPublishingEvent: {
          create: async ({ data }: { data: (typeof events)[number] }) => {
            events.push(data);
          },
        },
      }),
  },
});
const { PUT } =
  require("../app/api/admin/seo-articles/[id]/schedule/route") as {
    PUT: (
      request: Request,
      context: { params: { id: string } },
    ) => Promise<Response>;
  };
const put = (scheduledFor: unknown) =>
  PUT(
    new Request("http://localhost", {
      method: "PUT",
      body: JSON.stringify({ scheduledFor }),
    }),
    { params: { id: "article" } },
  );

async function main() {
  const future = new Date(Date.now() + 60 * 60_000).toISOString();
  assert.equal((await put(future)).status, 403);
  admin = { id: "admin" };
  assert.equal((await put("invalid")).status, 400);
  assert.equal((await put(new Date().toISOString())).status, 400);
  status = "draft";
  assert.equal((await put(future)).status, 409);
  assert.equal(updates, 0);
  status = "approved";
  assert.equal((await put(future)).status, 200);
  assert.equal(events[0]?.action, "auto_schedule");
  assert.equal(events[0]?.actorId, "admin");
  assert.deepEqual(JSON.parse(events[0]?.detail || ""), {
    approvedAt: approvedAt.toISOString(),
    scheduledFor: future,
  });
  assert.equal((await put(null)).status, 200);
  assert.equal(events[1]?.action, "auto_schedule_cancelled");
  assert.equal(events[1]?.detail, null);
  console.log("SEO per-article scheduling authorization tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
