import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";

type Rule = { trade: string; city: string; priceCents: number };
let identity: "anonymous" | "non-admin" | "admin" = "anonymous";
let operations = 0;
const rules = new Map<string, Rule>();
const key = (trade: string, city: string) => JSON.stringify([trade, city]);

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mockModule(specifier: string, exports: Record<string, unknown>) {
  const filename = require.resolve(specifier);
  const mock = new moduleConstructor(filename);
  mock.filename = filename;
  mock.loaded = true;
  mock.exports = exports;
  require.cache[filename] = mock;
}

mockModule("@/lib/server-auth", {
  resolveAuthUser: async () => identity === "anonymous"
    ? { error: "Authentication required", status: 401 }
    : { user: { email: identity === "admin" ? "admin@example.test" : "user@example.test" } },
});
mockModule("@/lib/prisma", {
  prisma: {
    leadPricing: {
      findMany: async () => {
        operations++;
        return [...rules.values()];
      },
      upsert: async ({ where, create, update }: {
        where: { trade_city: { trade: string; city: string } };
        create: Rule;
        update: { priceCents: number };
      }) => {
        operations++;
        const id = key(where.trade_city.trade, where.trade_city.city);
        const current = rules.get(id);
        if (!current && [...rules.values()].some((rule) => rule.trade === create.trade)) {
          throw new Prisma.PrismaClientKnownRequestError("Unique constraint", {
            code: "P2002",
            clientVersion: "test",
          });
        }
        rules.set(id, current ? { ...current, ...update } : create);
      },
      deleteMany: async ({ where }: { where: { trade: string; city: string } }) => {
        operations++;
        rules.delete(key(where.trade, where.city));
      },
    },
  },
});

const previousAdminEmails = process.env.ADMIN_EMAILS;
process.env.ADMIN_EMAILS = "admin@example.test";
const { GET, POST, DELETE } = require("../app/api/admin/lead-pricing/route") as {
  GET: () => Promise<Response>;
  POST: (request: NextRequest) => Promise<Response>;
  DELETE: (request: NextRequest) => Promise<Response>;
};
if (previousAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
else process.env.ADMIN_EMAILS = previousAdminEmails;

const post = (body: unknown) => POST(new NextRequest("http://localhost/api/admin/lead-pricing", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
}));
const remove = (trade = "plumbing", city = "default") => DELETE(new NextRequest(
  `http://localhost/api/admin/lead-pricing?${new URLSearchParams({ trade, city })}`,
  { method: "DELETE" },
));

test("anonymous and non-admin users cannot read or modify pricing", async () => {
  rules.clear();
  rules.set(key("plumbing", "default"), { trade: "plumbing", city: "default", priceCents: 500 });
  operations = 0;
  for (const actor of ["anonymous", "non-admin"] as const) {
    identity = actor;
    assert.equal((await GET()).status, 403);
    assert.equal((await post({ trade: "plumbing", city: "default", priceCents: 900 })).status, 403);
    assert.equal((await remove()).status, 403);
    assert.equal(operations, 0);
    assert.equal(rules.get(key("plumbing", "default"))?.priceCents, 500);
  }
});

test("an administrator can list, create, update, and delete an exact rule", async () => {
  identity = "admin";
  rules.clear();
  assert.equal((await post({ trade: " plumbing ", priceCents: 500 })).status, 200);
  assert.deepEqual(await (await GET()).json(), [{ trade: "plumbing", city: "default", priceCents: 500 }]);
  assert.equal((await post({ trade: "plumbing", city: "default", priceCents: 700 })).status, 200);
  assert.equal(rules.get(key("plumbing", "default"))?.priceCents, 700);
  assert.equal((await remove("plumbing", "other")).status, 200);
  assert.equal(rules.size, 1);
  assert.equal((await remove()).status, 200);
  assert.equal(rules.size, 0);
});

test("invalid prices, empty keys, and conflicting city rules do not change pricing", async () => {
  identity = "admin";
  rules.clear();
  assert.equal((await post({ trade: "plumbing", city: "default", priceCents: 500 })).status, 200);
  const before = operations;
  for (const invalid of [
    { trade: "", priceCents: 500 },
    { trade: "plumbing", city: "", priceCents: 500 },
    { trade: "plumbing", priceCents: 0 },
    { trade: "plumbing", priceCents: -1 },
    { trade: "plumbing", priceCents: 1.5 },
    { trade: "plumbing", priceCents: 2_147_483_648 },
  ]) {
    assert.equal((await post(invalid)).status, 400);
  }
  assert.equal((await remove("plumbing", "")).status, 400);
  assert.equal(operations, before);
  assert.equal((await post({ trade: "plumbing", city: "toronto", priceCents: 900 })).status, 409);
  assert.deepEqual([...rules.values()], [{ trade: "plumbing", city: "default", priceCents: 500 }]);
});
