import assert from "node:assert/strict";
import { NextRequest } from "next/server";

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

let queries = 0;
let events = 0;
let changed = 0;
let raced = false;
const timestamp = new Date("2026-01-01T00:00:00Z");
const valid = {
  id: "valid",
  title: "Kitchen ideas",
  caption: "Oak shelves",
  imageAlt: "Shelves",
  updatedAt: timestamp,
  moderatorId: "admin",
  clientPermissionAt: null,
  author: { role: "homeowner" },
};
mock("@/lib/prisma", {
  prisma: {
    inspirationPost: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        queries++;
        assert.equal(where.status, "scheduled");
        assert.deepEqual(where.approvedAt, { not: null });
        assert.deepEqual(where.imagePath, { not: null });
        assert.ok(where.moderationEvents);
        return [
          valid,
          { ...valid, id: "unsafe", caption: "contact me" },
          { ...valid, id: "contractor", author: { role: "contractor" } },
        ];
      },
    },
    $transaction: async (run: (tx: object) => Promise<boolean>) =>
      run({
        inspirationPost: {
          updateMany: async ({
            where,
          }: {
            where: { id: string; status: string; updatedAt: Date };
          }) => {
            assert.equal(where.id, "valid");
            assert.equal(where.status, "scheduled");
            assert.equal(where.updatedAt, timestamp);
            if (raced) return { count: 0 };
            changed++;
            return { count: 1 };
          },
        },
        inspirationModerationEvent: {
          create: async () => {
            events++;
          },
        },
        inspirationContentBundle: { updateMany: async () => ({ count: 1 }) },
      }),
  },
});
const { GET } = require("../app/api/cron/inspiration-publishing/route") as {
  GET: (request: Request) => Promise<Response>;
};
const call = (secret?: string) =>
  GET(
    new NextRequest("http://localhost/api/cron/inspiration-publishing", {
      headers: secret ? { authorization: `Bearer ${secret}` } : {},
    }),
  );

async function main() {
  process.env.CRON_SECRET = "test-secret";
  process.env.INSPIRATION_FEED_ENABLED = "true";
  process.env.INSPIRATION_DATABASE_READY = "true";
  process.env.VERCEL_ENV = "production";
  assert.equal((await call("wrong")).status, 401);
  assert.equal((await call("test-secret")).status, 200);
  assert.equal(queries, 0);
  process.env.INSPIRATION_SCHEDULED_PUBLISHING_ENABLED = "true";
  assert.equal((await call("test-secret")).status, 200);
  assert.equal(queries, 0);
  process.env.INSPIRATION_SCHEDULED_PUBLISHING_LIVE_APPROVED = "true";
  const response = await call("test-secret");
  assert.deepEqual(await response.json(), {
    publishedCount: 1,
    checkedCount: 3,
  });
  assert.equal(changed, 1);
  assert.equal(events, 1);
  raced = true;
  const retry = await call("test-secret");
  assert.equal((await retry.json()).publishedCount, 0);
  assert.equal(events, 1);
  delete process.env.CRON_SECRET;
  assert.equal((await call("test-secret")).status, 503);
  console.log(
    "Inspiration scheduled-publishing gates and moderation tests passed",
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
