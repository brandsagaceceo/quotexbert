import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { resolvePaidSubscriptionCreditGrant } from "../lib/proposed-subscription-credit-grants";
import {
  grantContractorCreditAllowance,
  grantPaidSubscriptionCredits,
  postLeadCreditEntry,
  postUniversalCreditEntry,
  purchaseUniversalCreditBundle,
} from "../lib/contractor-credits";
import {
  releaseContractorAiCredits,
  reserveContractorAiCredits,
  settleContractorAiCredits,
  type AiCreditMeterConfig,
} from "../lib/ai-credit-meter";

async function assertDisposableDatabase() {
  const marker = process.env.QX_FINANCE_TEST_MARKER ?? "";
  assert.match(marker, /^[0-9a-f]{32}$/);
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55439");
  assert.equal(url.username, "qx_local_test");
  assert.equal(url.pathname, `/qx_finance_${marker}`);
  const rows = await prisma.$queryRaw<
    Array<{ identity: string; database: string }>
  >`
    SELECT identity, current_database() AS database FROM qx_finance_guard.identity
  `;
  assert.deepEqual(rows, [
    { identity: marker, database: `qx_finance_${marker}` },
  ]);
}

const config: AiCreditMeterConfig = {
  model: "test-model",
  inputCreditsPerMillion: 1,
  cachedInputCreditsPerMillion: 1,
  outputCreditsPerMillion: 1,
  inputCostUsdMicrosPerMillion: 1,
  cachedInputCostUsdMicrosPerMillion: 1,
  outputCostUsdMicrosPerMillion: 1,
  dailyCreditLimit: 10_000,
  monthlyCreditLimit: 10_000,
  maxInputTokens: 10_000,
  lowBalanceThreshold: null,
};

async function main() {
  await assertDisposableDatabase();
  for (const flag of [
    "LEAD_CREDITS_ENABLED",
    "LEAD_CREDITS_DATABASE_READY",
    "LEAD_CREDIT_REFUNDS_ENABLED",
    "LEAD_CREDIT_REFUNDS_DATABASE_READY",
    "AI_PREPAID_CREDITS_ENABLED",
    "AI_PREPAID_CREDITS_DATABASE_READY",
    "CONTRACTOR_AI_CREDIT_SPENDING_ENABLED",
    "CONTRACTOR_AI_CREDIT_SPENDING_DATABASE_READY",
    "UNIVERSAL_CREDITS_ENABLED",
    "UNIVERSAL_CREDITS_DATABASE_READY",
    "UNIVERSAL_AI_CREDIT_FALLBACK_ENABLED",
    "UNIVERSAL_AI_CREDIT_FALLBACK_DATABASE_READY",
    "SUBSCRIPTION_CREDIT_GRANTS_ENABLED",
    "SUBSCRIPTION_CREDIT_GRANTS_DATABASE_READY",
  ])
    process.env[flag] = "true";

  const contractorId = `contractor-${randomUUID()}`;
  const otherId = `contractor-${randomUUID()}`;
  const homeownerId = `homeowner-${randomUUID()}`;
  await prisma.user.createMany({
    data: [
      {
        id: contractorId,
        email: `${contractorId}@example.test`,
        role: "contractor",
      },
      { id: otherId, email: `${otherId}@example.test`, role: "contractor" },
      {
        id: homeownerId,
        email: `${homeownerId}@example.test`,
        role: "homeowner",
      },
    ],
  });
  const invoice = {
    id: "invoice-test-1",
    status: "paid",
    amountPaidCents: 7_900,
    currency: "cad",
    billingReason: "subscription_cycle",
    periodEnd: Math.floor(new Date("2027-01-01T00:00:00Z").getTime() / 1000),
  };
  const metadata = { contractorId, qxbProposedPlanId: "basic-services" };
  assert.equal(
    resolvePaidSubscriptionCreditGrant(
      { ...invoice, status: "open" },
      metadata,
    ),
    null,
  );
  const grant = resolvePaidSubscriptionCreditGrant(invoice, metadata);
  assert.ok(grant);
  assert.deepEqual(
    (await grantPaidSubscriptionCredits(grant)).lead.status,
    "applied",
  );
  const duplicateGrant = await grantPaidSubscriptionCredits(grant);
  assert.equal(duplicateGrant.lead.status, "already_applied");
  assert.equal(duplicateGrant.ai.status, "already_applied");
  await assert.rejects(
    grantPaidSubscriptionCredits({ ...grant, aiCredits: 501 }),
    /IDEMPOTENCY_KEY_REUSED/,
  );
  await assert.rejects(
    grantPaidSubscriptionCredits({ ...grant, contractorId: otherId }),
    /IDEMPOTENCY_KEY_REUSED/,
  );
  await assert.rejects(
    grantContractorCreditAllowance({
      contractorId,
      planId: grant.planId,
      grantId: "introductory-trial:test",
      source: "trial",
      leadCredits: 3_000,
      aiCredits: 500,
    }),
    /TRIAL_BUSINESS_ELIGIBILITY_REVIEW_REQUIRED/,
  );
  assert.equal(
    await prisma.leadCreditTransaction.count({ where: { source: "trial" } }),
    0,
  );
  assert.equal(
    await prisma.aiCreditTransaction.count({ where: { source: "trial" } }),
    0,
  );
  assert.equal(
    await prisma.leadCreditWallet.count({ where: { contractorId: otherId } }),
    0,
  );

  const bundle = {
    contractorId,
    purchaseId: "checkout-test-1",
    totalCredits: 2_500,
    leadCredits: 2_200,
    aiCredits: 300,
  };
  assert.deepEqual(
    (await purchaseUniversalCreditBundle(bundle)).map((r) => r.status),
    ["applied", "applied"],
  );
  assert.deepEqual(
    (await purchaseUniversalCreditBundle(bundle)).map((r) => r.status),
    ["already_applied", "already_applied"],
  );
  await assert.rejects(
    purchaseUniversalCreditBundle({ ...bundle, contractorId: otherId }),
    /IDEMPOTENCY_KEY_REUSED/,
  );
  assert.equal(
    await prisma.universalCreditWallet.count({
      where: { contractorId: otherId },
    }),
    0,
  );

  const lead = await prisma.lead.create({
    data: {
      title: "Fictional test project",
      description: "Isolated local fixture",
      category: "Plumbing",
      homeownerId,
      published: true,
      status: "open",
    },
  });
  const unlock = {
    contractorId,
    kind: "lead_unlock" as const,
    source: "subscription" as const,
    leadId: lead.id,
    creditsDelta: -200,
    idempotencyKey: "lead-unlock-test-1",
  };
  assert.equal((await postLeadCreditEntry(unlock)).balanceCredits, 9_800);
  assert.equal(
    (
      await postLeadCreditEntry({
        ...unlock,
        idempotencyKey: "lead-unlock-retry",
      })
    ).status,
    "already_unlocked",
  );
  const original = await prisma.leadCreditTransaction.findUniqueOrThrow({
    where: { idempotencyKey: unlock.idempotencyKey },
  });
  await assert.rejects(
    postLeadCreditEntry({
      contractorId,
      kind: "refund",
      source: "legacy",
      leadId: lead.id,
      creditsDelta: 200,
      refundOfTransactionId: original.id,
      idempotencyKey: "lead-refund-wrong-source",
    }),
    /LEAD_REFUND_SOURCE_MISMATCH/,
  );
  const refund = {
    contractorId,
    kind: "refund" as const,
    leadId: lead.id,
    creditsDelta: 200,
    refundOfTransactionId: original.id,
    idempotencyKey: "lead-refund-test-1",
  };
  assert.equal((await postLeadCreditEntry(refund)).balanceCredits, 10_000);
  assert.equal((await postLeadCreditEntry(refund)).status, "already_refunded");
  const refundEntry = await prisma.leadCreditTransaction.findUniqueOrThrow({
    where: { idempotencyKey: refund.idempotencyKey },
  });
  assert.equal(refundEntry.source, "subscription");
  await assert.rejects(
    postLeadCreditEntry({ ...refund, contractorId: otherId }),
    /IDEMPOTENCY_KEY_REUSED|LEAD_REFUND_WITHOUT_UNLOCK/,
  );

  const universalUnlock = {
    contractorId,
    kind: "lead_unlock" as const,
    leadId: lead.id,
    creditsDelta: -125,
    idempotencyKey: "universal-lead-unlock-test-1",
  };
  assert.equal(
    (await postUniversalCreditEntry(universalUnlock)).status,
    "applied",
  );
  const universalEntry =
    await prisma.universalCreditTransaction.findUniqueOrThrow({
      where: { idempotencyKey: universalUnlock.idempotencyKey },
    });
  const universalRefund = {
    contractorId,
    kind: "refund" as const,
    refundOfTransactionId: universalEntry.id,
    creditsDelta: 125,
    idempotencyKey: "universal-lead-refund-test-1",
  };
  assert.equal(
    (await postUniversalCreditEntry(universalRefund)).status,
    "applied",
  );
  assert.equal(
    (await postUniversalCreditEntry(universalRefund)).status,
    "already_refunded",
  );
  const universalWallet = await prisma.universalCreditWallet.findUniqueOrThrow({
    where: { contractorId },
  });
  assert.equal(universalWallet.leadBalanceCredits, 2_200);
  assert.equal(universalWallet.aiBalanceCredits, 300);

  const requestId = randomUUID();
  const reservationInput = {
    contractorId,
    requestId,
    operationType: "assistant" as const,
    model: config.model,
    estimatedInputTokens: 100,
    maxOutputTokens: 100,
    requiredCredits: 120,
    config,
    allowUniversalFallback: true,
  };
  const reserved = await reserveContractorAiCredits(reservationInput);
  assert.equal(reserved.status, "reserved");
  if (reserved.status !== "reserved") throw new Error("Reservation failed");
  assert.equal(
    (await reserveContractorAiCredits(reservationInput)).status,
    "duplicate",
  );
  const settled = await settleContractorAiCredits({
    reservation: reserved.reservation,
    usage: { inputTokens: 80, cachedInputTokens: 0, outputTokens: 20 },
    actualCredits: 35,
    providerCostUsdMicros: BigInt(10),
  });
  assert.equal(settled.balanceCredits, 465);
  assert.equal(settled.includedAiCreditsCharged, true);
  await releaseContractorAiCredits(reserved.reservation);
  assert.equal(
    (await prisma.aiCreditWallet.findUniqueOrThrow({ where: { contractorId } }))
      .balanceCredits,
    465,
  );
  await assert.rejects(
    settleContractorAiCredits({
      reservation: reserved.reservation,
      usage: { inputTokens: 80, cachedInputTokens: 0, outputTokens: 20 },
      actualCredits: 35,
      providerCostUsdMicros: BigInt(10),
    }),
    /AI_CREDIT_RESERVATION_NOT_PENDING/,
  );
  const failed = await reserveContractorAiCredits({
    ...reservationInput,
    requestId: randomUUID(),
    requiredCredits: 90,
  });
  assert.equal(failed.status, "reserved");
  if (failed.status !== "reserved") throw new Error("Reservation failed");
  await releaseContractorAiCredits(failed.reservation);
  await releaseContractorAiCredits(failed.reservation);
  assert.equal(
    (await prisma.aiCreditWallet.findUniqueOrThrow({ where: { contractorId } }))
      .balanceCredits,
    465,
  );

  const mixed = await reserveContractorAiCredits({
    ...reservationInput,
    requestId: randomUUID(),
    requiredCredits: 500,
  });
  assert.equal(mixed.status, "reserved");
  if (mixed.status !== "reserved") throw new Error("Reservation failed");
  assert.deepEqual(
    mixed.reservation.items.map((item) => [item.source, item.credits]),
    [
      ["subscription", 465],
      ["purchased", 35],
    ],
  );
  const mixedResult = await settleContractorAiCredits({
    reservation: mixed.reservation,
    usage: { inputTokens: 80, cachedInputTokens: 0, outputTokens: 20 },
    actualCredits: 480,
    providerCostUsdMicros: BigInt(20),
  });
  assert.equal(mixedResult.balanceCredits, 0);
  assert.equal(mixedResult.universalBalanceCredits, 285);
  assert.equal(
    (
      await prisma.universalCreditWallet.findUniqueOrThrow({
        where: { contractorId },
      })
    ).leadBalanceCredits,
    2_200,
  );

  const concurrentGrant = {
    ...grant,
    contractorId: otherId,
    invoiceId: "invoice-concurrent-test",
  };
  const attempts = await Promise.allSettled([
    grantPaidSubscriptionCredits(concurrentGrant),
    grantPaidSubscriptionCredits(concurrentGrant),
  ]);
  assert.ok(attempts.some((result) => result.status === "fulfilled"));
  for (const result of attempts) {
    if (result.status === "rejected") {
      assert.ok(
        result.reason instanceof Prisma.PrismaClientKnownRequestError &&
          ["P2002", "P2034"].includes(result.reason.code),
      );
    }
  }
  const retry = await grantPaidSubscriptionCredits(concurrentGrant);
  assert.equal(retry.lead.status, "already_applied");
  assert.equal(retry.ai.status, "already_applied");
  assert.equal(
    (
      await prisma.leadCreditWallet.findUniqueOrThrow({
        where: { contractorId: otherId },
      })
    ).balanceCredits,
    10_000,
  );
  assert.equal(
    (
      await prisma.aiCreditWallet.findUniqueOrThrow({
        where: { contractorId: otherId },
      })
    ).balanceCredits,
    500,
  );
  assert.equal(
    await prisma.leadCreditTransaction.count({
      where: {
        idempotencyKey: "subscription-invoice:invoice-concurrent-test:lead",
      },
    }),
    1,
  );
  assert.equal(
    await prisma.aiCreditTransaction.count({
      where: {
        idempotencyKey: "subscription-invoice:invoice-concurrent-test:ai",
      },
    }),
    1,
  );

  const concurrentBundle = {
    ...bundle,
    contractorId: otherId,
    purchaseId: "checkout-concurrent-test",
  };
  const purchaseAttempts = await Promise.allSettled([
    purchaseUniversalCreditBundle(concurrentBundle),
    purchaseUniversalCreditBundle(concurrentBundle),
  ]);
  assert.ok(purchaseAttempts.some((result) => result.status === "fulfilled"));
  for (const result of purchaseAttempts) {
    if (result.status === "rejected") {
      assert.ok(
        result.reason instanceof Prisma.PrismaClientKnownRequestError &&
          ["P2002", "P2034"].includes(result.reason.code),
      );
    }
  }
  assert.deepEqual(
    (await purchaseUniversalCreditBundle(concurrentBundle)).map(
      (r) => r.status,
    ),
    ["already_applied", "already_applied"],
  );
  const otherUniversalWallet =
    await prisma.universalCreditWallet.findUniqueOrThrow({
      where: { contractorId: otherId },
    });
  assert.equal(otherUniversalWallet.leadBalanceCredits, 2_200);
  assert.equal(otherUniversalWallet.aiBalanceCredits, 300);
  assert.equal(
    await prisma.universalCreditTransaction.count({
      where: { walletId: otherUniversalWallet.id, kind: "purchase" },
    }),
    2,
  );

  const concurrentReservation = {
    ...reservationInput,
    contractorId: otherId,
    requestId: randomUUID(),
  };
  const reservationAttempts = await Promise.allSettled([
    reserveContractorAiCredits(concurrentReservation),
    reserveContractorAiCredits(concurrentReservation),
  ]);
  const successfulReservations = reservationAttempts.flatMap((result) =>
    result.status === "fulfilled" && result.value.status === "reserved"
      ? [result.value.reservation]
      : [],
  );
  assert.equal(successfulReservations.length, 1);
  for (const result of reservationAttempts) {
    if (result.status === "rejected") {
      assert.ok(
        result.reason instanceof Prisma.PrismaClientKnownRequestError &&
          ["P2002", "P2034"].includes(result.reason.code),
      );
    }
  }
  assert.equal(
    (await reserveContractorAiCredits(concurrentReservation)).status,
    "duplicate",
  );
  assert.equal(
    (
      await prisma.aiCreditWallet.findUniqueOrThrow({
        where: { contractorId: otherId },
      })
    ).balanceCredits,
    380,
  );
  const successfulReservation = successfulReservations[0];
  assert.ok(successfulReservation);
  await releaseContractorAiCredits(successfulReservation);
  assert.equal(
    (
      await prisma.aiCreditWallet.findUniqueOrThrow({
        where: { contractorId: otherId },
      })
    ).balanceCredits,
    500,
  );

  const competingInputs = [randomUUID(), randomUUID()].map((requestId) => ({
    ...reservationInput,
    contractorId: otherId,
    requestId,
    requiredCredits: 400,
    allowUniversalFallback: false,
  }));
  const competing = await Promise.allSettled(
    competingInputs.map((input) => reserveContractorAiCredits(input)),
  );
  const funded = competing.flatMap((result) =>
    result.status === "fulfilled" && result.value.status === "reserved"
      ? [result.value.reservation]
      : [],
  );
  assert.equal(funded.length, 1);
  for (const result of competing) {
    if (result.status === "rejected") {
      assert.ok(
        result.reason instanceof Prisma.PrismaClientKnownRequestError &&
          ["P2002", "P2034"].includes(result.reason.code),
      );
    } else {
      assert.ok(
        ["reserved", "insufficient_balance"].includes(result.value.status),
      );
    }
  }
  const fundedReservation = funded[0];
  assert.ok(fundedReservation);
  const unfundedInput = competingInputs.find(
    (input) => !fundedReservation.operationId.endsWith(input.requestId),
  );
  assert.ok(unfundedInput);
  assert.equal(
    (await reserveContractorAiCredits(unfundedInput)).status,
    "insufficient_balance",
  );
  await releaseContractorAiCredits(fundedReservation);
  assert.equal(
    (
      await prisma.aiCreditWallet.findUniqueOrThrow({
        where: { contractorId: otherId },
      })
    ).balanceCredits,
    500,
  );

  const secondLead = await prisma.lead.create({
    data: {
      title: "Second fictional project",
      description: "Isolated local fixture",
      category: "Plumbing",
      homeownerId,
      published: true,
      status: "open",
    },
  });
  const concurrentUnlock = {
    ...unlock,
    contractorId: otherId,
    leadId: secondLead.id,
    creditsDelta: -100,
  };
  const unlockAttempts = await Promise.allSettled([
    postLeadCreditEntry({
      ...concurrentUnlock,
      idempotencyKey: "concurrent-unlock-1",
    }),
    postLeadCreditEntry({
      ...concurrentUnlock,
      idempotencyKey: "concurrent-unlock-2",
    }),
  ]);
  assert.ok(unlockAttempts.some((result) => result.status === "fulfilled"));
  for (const result of unlockAttempts) {
    if (result.status === "rejected") {
      assert.ok(
        result.reason instanceof Prisma.PrismaClientKnownRequestError &&
          ["P2002", "P2034"].includes(result.reason.code),
      );
    }
  }
  assert.equal(
    (
      await postLeadCreditEntry({
        ...concurrentUnlock,
        idempotencyKey: "concurrent-unlock-retry",
      })
    ).status,
    "already_unlocked",
  );
  assert.equal(
    (
      await prisma.leadCreditWallet.findUniqueOrThrow({
        where: { contractorId: otherId },
      })
    ).balanceCredits,
    9_900,
  );
  assert.equal(
    await prisma.leadCreditTransaction.count({
      where: { leadId: secondLead.id, kind: "lead_unlock" },
    }),
    1,
  );

  await prisma.contractorSubscription.create({
    data: { contractorId: otherId, category: "Plumbing", status: "active" },
  });
  const includedLead = await prisma.lead.create({
    data: {
      title: "Included fictional project",
      description: "Isolated local fixture",
      category: "Plumbing",
      homeownerId,
      published: true,
      status: "open",
    },
  });
  assert.equal(
    (
      await postLeadCreditEntry({
        ...concurrentUnlock,
        leadId: includedLead.id,
        idempotencyKey: "included-lead",
      })
    ).status,
    "included",
  );
  assert.equal(
    (
      await prisma.leadCreditWallet.findUniqueOrThrow({
        where: { contractorId: otherId },
      })
    ).balanceCredits,
    9_900,
  );

  console.log("Disposable PostgreSQL credit ledger integration tests passed.");
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
