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
let stored: {
  weeklyLimit: number;
  autoPublish: boolean;
  paused: boolean;
} | null = null;
let events = 0;
mock("@/lib/seo/admin-auth", { resolveSeoAdmin: async () => admin });
mock("@/lib/prisma", {
  prisma: {
    seoPublishingSettings: {
      findUnique: async () => stored,
    },
    $transaction: async (run: (tx: object) => Promise<void>) =>
      run({
        seoPublishingSettings: {
          upsert: async ({
            update,
          }: {
            update: {
              weeklyLimit: number;
              autoPublish: boolean;
              paused: boolean;
            };
          }) => {
            stored = update;
          },
        },
        seoPublishingEvent: {
          create: async ({ data }: { data: { actorId: string } }) => {
            assert.equal(data.actorId, "admin");
            events++;
          },
        },
      }),
  },
});
const { GET, PUT } = require("../app/api/admin/seo-settings/route") as {
  GET: () => Promise<Response>;
  PUT: (request: Request) => Promise<Response>;
};
const put = (body: string) =>
  PUT(
    new Request("http://localhost/api/admin/seo-settings", {
      method: "PUT",
      body,
    }),
  );

async function main() {
  delete process.env.SEO_PUBLISHING_SCHEMA_READY;
  assert.equal((await GET()).status, 403);
  assert.equal((await put('{"weeklyLimit":4}')).status, 403);
  assert.equal(stored, null);
  admin = { id: "admin" };
  assert.equal((await GET()).status, 503);
  assert.equal((await put('{"weeklyLimit":4,"autoPublish":true,"paused":false}')).status, 503);
  assert.equal(events, 0);
  process.env.SEO_PUBLISHING_SCHEMA_READY = "true";
  assert.deepEqual(await (await GET()).json(), {
    weeklyLimit: 3,
    autoPublish: false,
    paused: false,
  });
  assert.equal((await put('{"weeklyLimit":6}')).status, 400);
  assert.equal((await put("bad json")).status, 400);
  assert.equal(events, 0);
  assert.equal(
    (await put('{"weeklyLimit":4,"autoPublish":true,"paused":false}')).status,
    200,
  );
  assert.deepEqual(stored, {
    weeklyLimit: 4,
    autoPublish: true,
    paused: false,
  });
  assert.equal(events, 1);
  assert.deepEqual(await (await GET()).json(), {
    weeklyLimit: 4,
    autoPublish: true,
    paused: false,
  });
  console.log("SEO schedule admin authorization and audit tests passed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
