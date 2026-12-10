import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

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
      upsert: async () => { operations++; throw new Error("Unexpected pricing write"); },
      deleteMany: async () => { operations++; throw new Error("Unexpected pricing delete"); },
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

test("administrators can read pricing but cannot change or delete it", async () => {
  identity = "admin";
  rules.clear();
  rules.set(key("plumbing", "default"), { trade: "plumbing", city: "default", priceCents: 500 });
  const result = await GET();
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await result.json(), [{ trade: "plumbing", city: "default", priceCents: 500 }]);
  operations = 0;
  assert.equal((await post({ trade: "plumbing", city: "default", priceCents: 700 })).status, 503);
  assert.equal((await post({ trade: "electrical", city: "default", priceCents: 900 })).status, 503);
  assert.equal((await remove()).status, 503);
  assert.equal(operations, 0);
  assert.deepEqual([...rules.values()], [{ trade: "plumbing", city: "default", priceCents: 500 }]);
});

test("environment flags cannot bypass the pricing write lock", async () => {
  identity = "admin";
  process.env.ADMIN_LEAD_PRICING_WRITES_ENABLED = "true";
  process.env.LEAD_PRICING_AUDIT_DATABASE_READY = "true";
  operations = 0;
  try {
    const response = await post({ trade: "plumbing", priceCents: 900 });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /approval and durable auditing/);
    assert.equal((await remove()).status, 503);
    assert.equal(operations, 0);
  } finally {
    delete process.env.ADMIN_LEAD_PRICING_WRITES_ENABLED;
    delete process.env.LEAD_PRICING_AUDIT_DATABASE_READY;
  }
});
