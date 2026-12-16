import assert from "node:assert/strict";
import { prisma } from "../lib/prisma";
import {
  getSeoDraftBudget,
  reserveSeoDraftSpend,
  settleSeoDraftSpend,
  summarizeSeoDraftSpend,
} from "../lib/ai-usage-budget";
import { assertIsolatedTestDatabase } from "./local-postgres-guard";

async function main() {
  await assertIsolatedTestDatabase();

  assert.equal(await prisma.analytics.count({ where: { eventName: "seo_drafting_spend" } }), 0,
    "Use a clean local budget ledger; refusing to alter existing entries");
  process.env.SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS = "249150";
  process.env.SEO_DRAFT_CONTEXT_WINDOW_TOKENS = "272000";
  process.env.SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION = "825000";
  process.env.SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION = "4950000";

  const ownedIds: string[] = [];
  try {
    const reservations = await Promise.all(
      Array.from({ length: 8 }, () => reserveSeoDraftSpend(5000)),
    );
    const accepted = reservations.filter((reservation) => reservation !== null);
    ownedIds.push(...accepted.map((reservation) => reservation.id));
    assert.equal(accepted.length, 1, "concurrent requests must not exceed the budget");
    const reservation = accepted[0];
    assert.ok(reservation);
    assert.equal((await getSeoDraftBudget())?.remainingMicros, 0);
    assert.equal(await reserveSeoDraftSpend(5000), null);

    await settleSeoDraftSpend(reservation, undefined);
    assert.equal((await getSeoDraftBudget())?.unresolvedCount, 1);
    const nextMonth = new Date();
    nextMonth.setUTCDate(1);
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
    const unresolved = await prisma.analytics.findMany({
      where: { id: { in: ownedIds } },
      select: { timestamp: true, eventData: true },
    });
    assert.equal(summarizeSeoDraftSpend(unresolved, 249150, nextMonth).remainingMicros, 0);
    await settleSeoDraftSpend(reservation, { input_tokens: 100, output_tokens: 50 });
    const budget = await getSeoDraftBudget();
    assert.equal(budget?.confirmedMicros, 330);
    assert.equal(budget?.heldMicros, 249150);
    assert.equal(budget?.unresolvedCount, 0);
    assert.equal(await reserveSeoDraftSpend(5000), null);

    const entries = await prisma.analytics.findMany({
      where: { id: { in: ownedIds } },
      select: { timestamp: true, eventData: true },
    });
    assert.equal(summarizeSeoDraftSpend(entries, 249150, nextMonth).remainingMicros, 249150);
    console.log("Isolated PostgreSQL SEO budget concurrency and reconciliation tests passed");
  } finally {
    if (ownedIds.length) {
      await prisma.analytics.deleteMany({ where: { id: { in: ownedIds } } });
    }
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => { await prisma.$disconnect(); });
