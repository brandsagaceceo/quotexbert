import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import Stripe from "stripe";

async function main() {
  const testDatabaseUrl = process.env.BATCH3_TEST_DATABASE_URL;
  const expectedEndpointId = process.env.BATCH3_TEST_NEON_ENDPOINT_ID;
  const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
  const explicitlyIsolated =
    process.env.BATCH3_TEST_DATABASE_ISOLATED === "true";
  const optIn = process.env.RUN_BATCH3_INTEGRATION_TESTS === "true";
  if (
    !optIn ||
    !testDatabaseUrl ||
    !expectedEndpointId ||
    !explicitlyIsolated ||
    !stripeSecretKey?.startsWith("sk_test_")
  ) {
    console.log(
      "SKIP: Batch 3 integration test requires explicit isolated Neon and Stripe test-mode configuration.",
    );
    return;
  }

  const databaseUrl = new URL(testDatabaseUrl);
  if (
    !databaseUrl.hostname.includes(expectedEndpointId) ||
    databaseUrl.pathname.replace(/^\/+/, "") !== "neondb"
  ) {
    throw new Error(
      "The configured integration database does not match the approved Neon endpoint and neondb database.",
    );
  }
  if (process.env.BATCH3_PRODUCTION_NEON_ENDPOINT_ID === expectedEndpointId) {
    throw new Error("The integration database endpoint is marked as Production.");
  }

  const stripe = new Stripe(stripeSecretKey);
  const stripeAccount = await stripe.accounts.retrieve();
  assert.ok(stripeAccount.id);

  const database = new PrismaClient({
    datasources: { db: { url: testDatabaseUrl } },
  });
  const email = `batch3-${randomUUID()}@example.invalid`;
  const rollback = new Error("BATCH3_TEST_ROLLBACK");
  try {
    try {
      await database.$transaction(async (transaction) => {
        const contractor = await transaction.user.create({
          data: { email, role: "contractor" },
          select: { id: true },
        });
        const wallet = await transaction.aiCreditWallet.create({
          data: { contractorId: contractor.id, balance: 2 },
          select: { id: true },
        });
        await transaction.aiCreditLedgerEntry.create({
          data: {
            walletId: wallet.id,
            amount: 2,
            reason: "integration_test",
            idempotencyKey: `batch3-test:${randomUUID()}`,
          },
        });
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
    assert.equal(await database.user.count({ where: { email } }), 0);
    console.log(
      "PASS: Isolated Neon transaction rolled back cleanly; Stripe test-mode account access verified without creating a charge.",
    );
  } finally {
    await database.$disconnect();
  }
}

main().catch((error) => {
  console.error("Batch 3 isolated integration test failed:", error);
  process.exitCode = 1;
});
