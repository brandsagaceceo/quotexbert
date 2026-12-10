import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

type CreditType = "lead" | "ai";
type Entry = {
  kind: string;
  source: string;
  creditsDelta: number;
  note: string;
  metadata: { origin: string; adminId: string; requestId: string };
  wallet: { contractorId: string };
};
let identity: "anonymous" | "non-admin" | "admin" = "anonymous";
let databaseCalls = 0;
let writes = 0;
let invoiceFails = false;
let adminId = "admin-1";
const records = { lead: new Map<string, Entry>(), ai: new Map<string, Entry>() };
const balances = { lead: 100, ai: 100 };
const sourceBalances = { lead: 100, ai: 100 };

const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mockModule(specifier: string, exports: Record<string, unknown>) {
  const filename = require.resolve(specifier);
  const mock = new moduleConstructor(filename);
  mock.filename = filename;
  mock.loaded = true;
  mock.exports = exports;
  require.cache[filename] = mock;
}

function ledger(type: CreditType) {
  return {
    findUnique: async ({ where }: { where: { idempotencyKey: string } }) => {
      databaseCalls++;
      return records[type].get(where.idempotencyKey) ?? null;
    },
  };
}
const wallet = (type: CreditType) => ({
  findUnique: async () => {
    databaseCalls++;
    return { id: `${type}-wallet`, balanceCredits: balances[type], entries: [] };
  },
});
const tx = {
  user: {
    findUnique: async () => {
      databaseCalls++;
      return { id: "contractor-1", email: "contractor@example.test", name: null, role: "contractor", isActive: true };
    },
  },
  leadCreditTransaction: ledger("lead"),
  aiCreditTransaction: ledger("ai"),
  leadCreditWallet: wallet("lead"),
  aiCreditWallet: wallet("ai"),
  universalCreditWallet: { findUnique: async () => null },
};
const prisma = {
  ...tx,
  transaction: {
    findMany: async () => {
      databaseCalls++;
      if (invoiceFails) throw new Error("fictional database error");
      return [{ id: "entry-1", amount: 10, stripeInvoiceId: "invoice-1", createdAt: new Date("2026-01-01") }];
    },
  },
  universalCreditTransaction: { findMany: async () => [] },
  $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
};
mockModule("@/lib/prisma", { prisma });
mockModule("@/lib/seo/admin-auth", {
  resolveSeoAdmin: async () => identity === "admin" ? { id: adminId } : null,
});
type Posted = {
  contractorId: string; kind: string; source: string; creditsDelta: number;
  idempotencyKey: string; note: string;
  metadata: { origin: string; adminId: string; requestId: string };
};
async function post(type: CreditType, input: Posted) {
  if (input.creditsDelta < 0 && sourceBalances[type] < -input.creditsDelta) {
    return { status: "insufficient_balance", balanceCredits: balances[type] };
  }
  writes++;
  balances[type] += input.creditsDelta;
  records[type].set(input.idempotencyKey, {
    kind: input.kind, source: input.source, creditsDelta: input.creditsDelta,
    note: input.note, metadata: input.metadata, wallet: { contractorId: input.contractorId },
  });
  return { status: "applied", balanceCredits: balances[type] };
}
mockModule("@/lib/contractor-credits", {
  postLeadCreditEntry: (input: Posted) => post("lead", input),
  postAiCreditEntry: (input: Posted) => post("ai", input),
});

const adjustments = require("../app/api/admin/credit-adjustments/route") as {
  GET: (request: Request) => Promise<Response>;
  POST: (request: Request) => Promise<Response>;
};
const revenue = require("../app/api/admin/revenue/route") as { GET: () => Promise<Response> };
const requestId = "b644a99a-72b2-4a2d-b1ab-b4dd2d7feaae";
const body = {
  contractorId: "contractor-1", creditType: "lead", creditsDelta: 10,
  source: "administrative", reason: "Approved correction", requestId,
};
const adjustment = (input: unknown = body) => adjustments.POST(new NextRequest(
  "http://localhost/api/admin/credit-adjustments",
  { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) },
));
const lookup = () => adjustments.GET(new Request("http://localhost/api/admin/credit-adjustments?contractorId=contractor-1"));

test("revenue and credit endpoints reject anonymous and non-admin callers before data access", async () => {
  databaseCalls = 0;
  for (const actor of ["anonymous", "non-admin"] as const) {
    identity = actor;
    assert.equal((await revenue.GET()).status, 403);
    assert.equal((await lookup()).status, 403);
    assert.equal((await adjustment()).status, 403);
  }
  assert.equal(databaseCalls, 0);
  assert.equal(writes, 0);
});

test("adjustments remain disabled unless the explicit flag and both database gates are set", async () => {
  identity = "admin";
  delete process.env.ADMIN_CREDIT_ADJUSTMENTS_ENABLED;
  process.env.LEAD_CREDITS_DATABASE_READY = "true";
  process.env.AI_PREPAID_CREDITS_DATABASE_READY = "true";
  process.env.LEAD_CREDITS_ENABLED = "true";
  process.env.AI_PREPAID_CREDITS_ENABLED = "true";
  assert.equal((await adjustment()).status, 503);
  process.env.ADMIN_CREDIT_ADJUSTMENTS_ENABLED = "true";
  delete process.env.AI_PREPAID_CREDITS_DATABASE_READY;
  assert.equal((await adjustment()).status, 503);
  process.env.AI_PREPAID_CREDITS_DATABASE_READY = "true";
  delete process.env.LEAD_CREDITS_ENABLED;
  assert.equal((await adjustment()).status, 503);
  process.env.LEAD_CREDITS_ENABLED = "true";
  assert.equal(writes, 0);
});

test("authorized adjustments are audited, idempotent and isolated across credit types", async () => {
  identity = "admin";
  const balancesResponse = await lookup();
  assert.equal(balancesResponse.status, 200);
  assert.match(balancesResponse.headers.get("cache-control") || "", /no-store/);
  const account = await balancesResponse.json();
  assert.equal(account.lead.balanceCredits, 100);
  assert.equal(account.ai.balanceCredits, 100);
  const result = await adjustment();
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { status: "applied" });
  assert.equal(balances.lead, 110);
  assert.equal(balances.ai, 100);
  const entry = records.lead.get(`admin-credit-adjustment:${requestId}`);
  assert.deepEqual(entry?.metadata, { origin: "admin", adminId: "admin-1", requestId });
  assert.equal(entry?.note, "Approved correction");
  assert.deepEqual(await (await adjustment()).json(), { status: "already_applied" });
  assert.equal(writes, 1);
  assert.equal((await adjustment({ ...body, reason: "Different reason" })).status, 409);
  assert.equal((await adjustment({ ...body, creditType: "ai" })).status, 409);
  adminId = "admin-2";
  assert.equal((await adjustment()).status, 409);
  adminId = "admin-1";
  assert.equal(writes, 1);
});

test("invalid inputs and insufficient source credits cannot modify balances", async () => {
  const before = writes;
  const fresh = "032ea145-7dfd-4c12-8571-56e3bb9079ad";
  for (const input of [
    { ...body, requestId: fresh, reason: "" },
    { ...body, requestId: fresh, creditsDelta: 1.5 },
    { ...body, requestId: fresh, source: "subscription" },
    { ...body, requestId: "bad" },
  ]) assert.equal((await adjustment(input)).status, 400);
  const insufficient = await adjustment({ ...body, requestId: fresh, creditsDelta: -101, source: "subscription" });
  assert.equal(insufficient.status, 409);
  assert.equal((await insufficient.json()).code, "INSUFFICIENT_CREDITS");
  assert.equal(writes, before);
  assert.equal(balances.lead, 110);
});

test("AI credits can be adjusted independently and negative entries retain their source", async () => {
  const aiRequest = "123ea145-7dfd-4c12-8571-56e3bb9079ad";
  const leadRequest = "223ea145-7dfd-4c12-8571-56e3bb9079ad";
  assert.equal((await adjustment({ ...body, requestId: aiRequest, creditType: "ai", creditsDelta: 7 })).status, 200);
  assert.equal(balances.ai, 107);
  assert.equal(balances.lead, 110);
  assert.equal((await adjustment({ ...body, requestId: leadRequest, creditsDelta: -10, source: "subscription" })).status, 200);
  assert.equal(balances.lead, 100);
  assert.equal(records.lead.get(`admin-credit-adjustment:${leadRequest}`)?.source, "subscription");
});

test("admin overview returns real recorded entries, effective flags and explicit errors without prices", async () => {
  identity = "admin";
  const response = await revenue.GET();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control") || "", /no-store/);
  const data = await response.json();
  assert.equal(data.invoiceRecords[0].stripeInvoiceId, "invoice-1");
  assert.equal(data.leadPurchaseRecords, null);
  assert.ok(data.leadPurchaseError);
  assert.equal(data.plans.some((plan: Record<string, unknown>) => "monthlyPriceCad" in plan), false);
  const originalError = console.error;
  console.error = () => {};
  try {
    invoiceFails = true;
    const failed = await (await revenue.GET()).json();
    assert.equal(failed.invoiceRecords, null);
    assert.match(failed.invoiceError, /unavailable/);
  } finally {
    invoiceFails = false;
    console.error = originalError;
  }
});
