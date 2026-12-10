import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { prisma } from "../lib/prisma";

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

  const doc = readFileSync("docs/REVENUE-ACTIVATION-APPROVAL.md", "utf8");
  const sql = doc.match(/\*\*E\. Lead-pricing approval and audit history\.\*\*[\s\S]*?```sql\s*([\s\S]*?)```/)?.[1];
  assert.ok(sql, "Pricing audit SQL proposal is missing");
  const statements = sql.split(";").map((statement) => statement.trim()).filter(Boolean);
  assert.equal(statements.length, 2);
  for (const statement of statements) await prisma.$executeRawUnsafe(statement);

  const admin = `admin-${randomUUID()}`;
  await prisma.user.create({ data: { id: admin, email: `${admin}@example.invalid`, role: "admin" } });
  const addEvent = (action: string, previous: number | null, next: number | null, reason = "Fictional reason", requestId = randomUUID()) =>
    prisma.$executeRaw`
      INSERT INTO "public"."lead_pricing_audit_events"
        ("id", "requestId", "actorId", "approvedById", "approvalReference", "reason",
         "action", "trade", "city", "previousPriceCents", "newPriceCents")
      VALUES (${randomUUID()}, ${requestId}::uuid, ${admin}, ${admin}, 'fictional approval', ${reason},
              ${action}, 'plumbing', 'default', ${previous}, ${next})
    `;
  await addEvent("create", null, 500);
  await addEvent("update", 500, 700);
  await addEvent("delete", 700, null);
  await assert.rejects(addEvent("create", null, null));
  await assert.rejects(addEvent("update", 500, null));
  await assert.rejects(addEvent("delete", null, null));
  await assert.rejects(addEvent("create", null, 500, " "));
  const requestId = randomUUID();
  await addEvent("create", null, 100, "Fictional reason", requestId);
  await assert.rejects(addEvent("create", null, 100, "Fictional reason", requestId));
  const count = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*)::bigint AS count FROM "public"."lead_pricing_audit_events"
  `;
  assert.equal(count[0]?.count, BigInt(4));
  console.log("Disposable PostgreSQL pricing audit SQL proposal tests passed.");
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
