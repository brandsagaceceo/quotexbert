import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../lib/prisma";
import { postLeadCreditEntry } from "../lib/contractor-credits";

async function main() {
  const marker = process.env.QX_FINANCE_TEST_MARKER ?? "";
  assert.match(marker, /^[0-9a-f]{32}$/);
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55439");
  assert.equal(url.username, "qx_local_test");
  assert.equal(url.pathname, `/qx_finance_${marker}`);
  const identity = await prisma.$queryRaw<Array<{ identity: string; database: string }>>`
    SELECT identity, current_database() AS database FROM qx_finance_guard.identity
  `;
  assert.deepEqual(identity, [{ identity: marker, database: `qx_finance_${marker}` }]);

  let admin = false;
  const filename = require.resolve("@/lib/seo/admin-auth");
  const Module = require("node:module").Module as new (id: string) => NodeModule;
  const mock = new Module(filename);
  mock.filename = filename;
  mock.loaded = true;
  mock.exports = { resolveSeoAdmin: async () => admin ? { id: "fixture-admin" } : null };
  require.cache[filename] = mock;
  const { POST } = require("../app/api/admin/credit-adjustments/route") as { POST: (request: Request) => Promise<Response> };
  const contractorId = `contractor-${randomUUID()}`;
  await prisma.user.create({ data: { id: contractorId, email: `${contractorId}@example.invalid`, role: "contractor" } });
  const base = { contractorId, creditType: "lead", creditsDelta: 100, source: "administrative", reason: "Fictional correction", requestId: randomUUID() };
  const send = (body: typeof base) => POST(new Request("http://localhost/api/admin/credit-adjustments", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  for (const flag of ["ADMIN_CREDIT_ADJUSTMENTS_ENABLED", "LEAD_CREDITS_ENABLED", "LEAD_CREDITS_DATABASE_READY", "AI_PREPAID_CREDITS_ENABLED", "AI_PREPAID_CREDITS_DATABASE_READY"]) {
    process.env[flag] = "false";
  }
  assert.equal((await send(base)).status, 403);
  admin = true;
  assert.equal((await send(base)).status, 503);
  for (const flag of ["ADMIN_CREDIT_ADJUSTMENTS_ENABLED", "LEAD_CREDITS_ENABLED", "LEAD_CREDITS_DATABASE_READY", "AI_PREPAID_CREDITS_ENABLED", "AI_PREPAID_CREDITS_DATABASE_READY"]) {
    process.env[flag] = "true";
  }
  assert.equal((await send(base)).status, 200);
  assert.equal((await (await send(base)).json()).status, "already_applied");
  assert.equal((await send({ ...base, creditType: "ai" })).status, 409);
  const entry = await prisma.leadCreditTransaction.findUniqueOrThrow({ where: { idempotencyKey: `admin-credit-adjustment:${base.requestId}` } });
  assert.equal(entry.note, base.reason);
  assert.deepEqual(entry.metadata, { origin: "admin", adminId: "fixture-admin", requestId: base.requestId });

  const same = { ...base, requestId: randomUUID() };
  const sameResults = await Promise.all([send(same), send(same)]);
  assert.ok(sameResults.every((response) => response.status === 200 || response.status === 409));
  assert.equal((await (await send(same)).json()).status, "already_applied");
  assert.equal(await prisma.leadCreditTransaction.count({ where: { idempotencyKey: `admin-credit-adjustment:${same.requestId}` } }), 1);

  const cross = { ...base, requestId: randomUUID() };
  const crossResults = await Promise.all([send(cross), send({ ...cross, creditType: "ai" })]);
  assert.ok(crossResults.every((response) => response.status === 200 || response.status === 409));
  const crossKey = `admin-credit-adjustment:${cross.requestId}`;
  assert.equal(await prisma.leadCreditTransaction.count({ where: { idempotencyKey: crossKey } }) +
    await prisma.aiCreditTransaction.count({ where: { idempotencyKey: crossKey } }), 1);

  const different = [randomUUID(), randomUUID()].map((requestId) => ({ ...base, requestId }));
  const results = await Promise.all(different.map(send));
  for (const [i, response] of results.entries()) {
    assert.ok(response.status === 200 || response.status === 409);
    const input = different[i];
    assert.ok(input);
    if (response.status === 409) assert.equal((await send(input)).status, 200);
  }
  for (const input of different) {
    assert.equal(await prisma.leadCreditTransaction.count({ where: { idempotencyKey: `admin-credit-adjustment:${input.requestId}` } }), 1);
  }
  const before = await prisma.leadCreditWallet.findUniqueOrThrow({ where: { contractorId } });
  const insufficient = { ...base, requestId: randomUUID(), creditsDelta: -1, source: "trial" };
  assert.equal((await send(insufficient)).status, 409);
  assert.equal(await prisma.leadCreditTransaction.count({ where: { idempotencyKey: `admin-credit-adjustment:${insufficient.requestId}` } }), 0);
  assert.equal((await prisma.leadCreditWallet.findUniqueOrThrow({ where: { contractorId } })).balanceCredits, before.balanceCredits);
  const rollbackKey = `rollback:${randomUUID()}`;
  await assert.rejects(prisma.$transaction(async (tx) => {
    await postLeadCreditEntry({ contractorId, kind: "adjustment", source: "administrative", creditsDelta: 50, idempotencyKey: rollbackKey }, tx);
    throw new Error("fictional rollback");
  }), /fictional rollback/);
  assert.equal(await prisma.leadCreditTransaction.count({ where: { idempotencyKey: rollbackKey } }), 0);
  assert.equal((await prisma.leadCreditWallet.findUniqueOrThrow({ where: { contractorId } })).balanceCredits, before.balanceCredits);
  console.log("Disposable PostgreSQL admin credit adjustment tests passed.");
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
