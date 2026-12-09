import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { NextRequest } from "next/server";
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
  const identity = await prisma.$queryRaw<
    Array<{ identity: string; database: string }>
  >`SELECT identity, current_database() AS database FROM qx_finance_guard.identity`;
  assert.deepEqual(identity, [
    { identity: marker, database: `qx_finance_${marker}` },
  ]);

  const blockHttp = (): never => {
    throw new Error("OFFLINE_TEST_HTTP_FORBIDDEN");
  };
  http.request = blockHttp;
  http.get = blockHttp;
  https.request = blockHttp;
  https.get = blockHttp;
  globalThis.fetch = async () => {
    throw new Error("OFFLINE_TEST_FETCH_FORBIDDEN");
  };

  for (const flag of [
    "LEAD_CREDITS_ENABLED",
    "LEAD_CREDITS_DATABASE_READY",
    "AI_PREPAID_CREDITS_ENABLED",
    "AI_PREPAID_CREDITS_DATABASE_READY",
    "UNIVERSAL_CREDITS_ENABLED",
    "UNIVERSAL_CREDITS_DATABASE_READY",
    "SUBSCRIPTION_CREDIT_GRANTS_ENABLED",
    "SUBSCRIPTION_CREDIT_GRANTS_DATABASE_READY",
  ]) {
    process.env[flag] = "true";
  }
  process.env.STRIPE_SECRET_KEY = "sk_test_offline_fixture_not_a_credential";
  process.env.STRIPE_WEBHOOK_SECRET = randomBytes(32).toString("hex");
  const { getStripe } = await import("../lib/stripe");
  const stripe = getStripe();
  const { POST } = await import("../app/api/webhooks/stripe/route");
  const { POST: legacyPOST } = await import("../app/api/stripe/webhook/route");

  const contractorId = `contractor-${randomUUID()}`;
  const otherId = `contractor-${randomUUID()}`;
  const customerId = "cus_offline_fixture";
  await prisma.user.createMany({
    data: [
      {
        id: contractorId,
        email: `${contractorId}@example.test`,
        role: "contractor",
        stripeCustomerId: customerId,
        notifyMessageInApp: false,
      },
      {
        id: otherId,
        email: `${otherId}@example.test`,
        role: "contractor",
        stripeCustomerId: "cus_other_offline_fixture",
        notifyMessageInApp: false,
      },
    ],
  });

  const subscriptionId = "sub_offline_plan";
  const topUpSubscriptionId = "sub_offline_topup";
  const trial = await prisma.contractorIntroductoryTrial.create({
    data: {
      contractorId,
      proposedPlanId: "basic-services",
      status: "pending",
    },
  });
  const topUp = await prisma.contractorMonthlyCreditTopUp.create({
    data: {
      contractorId,
      priceCad: 25,
      totalCredits: 2500,
      leadCredits: 2000,
      aiCredits: 500,
      consentAt: new Date(),
      consentVersion: "monthly-credit-top-up-v1",
    },
  });
  const subscriptionFixtures: Record<string, object> = {
    [subscriptionId]: {
      id: subscriptionId,
      customer: customerId,
      metadata: {
        contractorId,
        qxbProposedPlanId: "basic-services",
        qxbTrialReservationId: trial.id,
      },
    },
    [topUpSubscriptionId]: {
      id: topUpSubscriptionId,
      customer: customerId,
      status: "active",
      cancel_at_period_end: false,
      metadata: {
        qxbMonthlyCreditTopUp: "true",
        topUpId: topUp.id,
        contractorId,
        priceCad: "25",
        totalCredits: "2500",
        leadCredits: "2000",
        aiCredits: "500",
      },
      items: {
        data: [
          {
            quantity: 1,
            price: {
              unit_amount: 2500,
              currency: "cad",
              recurring: { interval: "month" },
            },
          },
        ],
      },
    },
  };
  Object.defineProperty(stripe.subscriptions, "retrieve", {
    value: async (id: string) => {
      const fixture = subscriptionFixtures[id];
      if (!fixture) throw new Error("UNKNOWN_OFFLINE_SUBSCRIPTION");
      return fixture;
    },
  });

  async function send(
    type: string,
    object: object,
    eventId: string,
    validSignature = true,
    livemode = false,
    handler: typeof POST = POST,
  ) {
    const body = JSON.stringify({
      id: eventId,
      object: "event",
      livemode,
      type,
      data: { object },
    });
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: body,
      secret: validSignature ? process.env.STRIPE_WEBHOOK_SECRET! : "invalid",
    });
    return handler(
      new NextRequest("http://localhost/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": signature },
        body,
      }),
    );
  }

  const purchase = {
    id: "cs_offline_purchase",
    mode: "payment",
    payment_status: "paid",
    currency: "cad",
    amount_total: 2500,
    customer: customerId,
    payment_intent: "pi_offline_purchase",
    metadata: {
      qxbCreditPurchase: "true",
      contractorId,
      priceCad: "25",
      totalCredits: "2500",
      leadCredits: "2000",
      aiCredits: "500",
    },
  };
  process.env.QX_STRIPE_ACCEPTANCE_TEST = "true";
  assert.equal(
    (
      await send(
        "checkout.session.completed",
        purchase,
        "evt_live_rejected",
        true,
        true,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await send(
        "payment_intent.succeeded",
        { id: "pi_live_rejected" },
        "evt_legacy_live_rejected",
        true,
        true,
        legacyPOST,
      )
    ).status,
    400,
  );
  assert.equal(await prisma.universalCreditWallet.count(), 0);
  assert.equal(
    (
      await send(
        "checkout.session.completed",
        purchase,
        "evt_bad_signature",
        false,
      )
    ).status,
    400,
  );
  assert.equal(await prisma.universalCreditWallet.count(), 0);
  assert.equal(
    (
      await send(
        "checkout.session.completed",
        { ...purchase, payment_status: "unpaid" },
        "evt_unpaid",
      )
    ).status,
    200,
  );
  assert.equal(await prisma.universalCreditWallet.count(), 0);
  assert.equal(
    (
      await send(
        "checkout.session.async_payment_failed",
        { ...purchase, id: "cs_failed_purchase", payment_status: "unpaid" },
        "evt_async_failed",
      )
    ).status,
    200,
  );
  assert.equal(await prisma.universalCreditWallet.count(), 0);
  assert.equal(
    (
      await send(
        "checkout.session.async_payment_succeeded",
        { ...purchase, payment_status: "unpaid" },
        "evt_async_unpaid",
      )
    ).status,
    500,
  );
  assert.equal(
    (
      await send(
        "checkout.session.completed",
        { ...purchase, customer: "cus_other_offline_fixture" },
        "evt_wrong_owner",
      )
    ).status,
    500,
  );
  assert.equal(await prisma.universalCreditWallet.count(), 0);
  assert.equal(
    (
      await send(
        "checkout.session.async_payment_succeeded",
        purchase,
        "evt_async_paid",
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        "checkout.session.async_payment_succeeded",
        purchase,
        "evt_async_paid_retry",
      )
    ).status,
    200,
  );
  assert.equal(
    (await send("checkout.session.completed", purchase, "evt_purchase")).status,
    200,
  );
  delete process.env.QX_STRIPE_ACCEPTANCE_TEST;
  assert.equal(
    (await send("checkout.session.completed", purchase, "evt_purchase")).status,
    200,
  );
  assert.equal(
    (await send("checkout.session.completed", purchase, "evt_purchase_retry"))
      .status,
    200,
  );
  let wallet = await prisma.universalCreditWallet.findUniqueOrThrow({
    where: { contractorId },
  });
  assert.deepEqual(
    [wallet.leadBalanceCredits, wallet.aiBalanceCredits],
    [2000, 500],
  );
  assert.equal(await prisma.universalCreditTransaction.count(), 2);
  assert.equal(
    await prisma.universalCreditWallet.count({
      where: { contractorId: otherId },
    }),
    0,
  );

  const invoice = {
    id: "in_offline_plan",
    parent: { subscription_details: { subscription: subscriptionId } },
    customer: customerId,
    status: "paid",
    paid: true,
    amount_paid: 7900,
    subtotal: 7900,
    currency: "cad",
    billing_reason: "subscription_cycle",
    period_end: 1800000000,
  };
  assert.equal(
    (await send("invoice.payment_succeeded", invoice, "evt_plan_before_activation"))
      .status,
    500,
  );
  assert.equal(
    await prisma.leadCreditTransaction.count({
      where: { source: "subscription" },
    }),
    0,
  );
  await prisma.contractorIntroductoryTrial.update({
    where: { id: trial.id },
    data: {
      status: "trialing",
      stripeSubscriptionId: subscriptionId,
      trialStart: new Date("2026-01-01T00:00:00Z"),
      trialEnd: new Date("2026-01-08T00:00:00Z"),
    },
  });
  assert.equal(
    (
      await send(
        "invoice.payment_succeeded",
        { ...invoice, customer: "cus_other_offline_fixture" },
        "evt_plan_wrong_customer",
      )
    ).status,
    500,
  );
  assert.equal(
    await prisma.leadCreditTransaction.count({
      where: { source: "subscription" },
    }),
    0,
  );
  assert.equal(
    (
      await send(
        "invoice.payment_succeeded",
        invoice,
        "evt_plan_before_activation",
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await prisma.contractorIntroductoryTrial.findUniqueOrThrow({
        where: { id: trial.id },
      })
    ).status,
    "converted",
  );
  assert.equal(
    (
      await send(
        "invoice.payment_succeeded",
        { ...invoice, parent: null, subscription: subscriptionId },
        "evt_plan_retry",
      )
    ).status,
    200,
  );
  assert.equal(
    await prisma.leadCreditTransaction.count({
      where: { source: "subscription" },
    }),
    1,
  );
  assert.equal(
    await prisma.aiCreditTransaction.count({
      where: { source: "subscription" },
    }),
    1,
  );
  assert.equal(
    (
      await prisma.leadCreditWallet.findUniqueOrThrow({
        where: { contractorId },
      })
    ).balanceCredits,
    10000,
  );
  assert.equal(
    (await prisma.aiCreditWallet.findUniqueOrThrow({ where: { contractorId } }))
      .balanceCredits,
    500,
  );
  assert.equal(
    (
      await send(
        "invoice.payment_succeeded",
        { ...invoice, id: "in_offline_underpaid", amount_paid: 7800 },
        "evt_underpaid",
      )
    ).status,
    200,
  );
  assert.equal(
    await prisma.leadCreditTransaction.count({
      where: { source: "subscription" },
    }),
    1,
  );
  assert.equal(
    await prisma.aiCreditTransaction.count({
      where: { source: "subscription" },
    }),
    1,
  );

  const topUpCheckout = {
    id: "cs_offline_topup",
    mode: "subscription",
    status: "complete",
    payment_status: "paid",
    customer: customerId,
    subscription: topUpSubscriptionId,
    metadata: {
      qxbMonthlyCreditTopUp: "true",
      topUpId: topUp.id,
      contractorId,
    },
  };
  assert.equal(
    (
      await send(
        "checkout.session.completed",
        topUpCheckout,
        "evt_topup_checkout",
      )
    ).status,
    200,
  );
  const topUpInvoice = {
    ...invoice,
    id: "in_offline_topup",
    parent: { subscription_details: { subscription: topUpSubscriptionId } },
    amount_paid: 2500,
    subtotal: 2500,
    payments: {
      has_more: false,
      data: [
        {
          payment: {
            type: "payment_intent",
            payment_intent: "pi_offline_topup",
          },
        },
      ],
    },
  };
  assert.equal(
    (await send("invoice.payment_succeeded", topUpInvoice, "evt_topup_paid"))
      .status,
    200,
  );
  assert.equal(
    (
      await send(
        "invoice.payment_succeeded",
        { ...topUpInvoice, parent: null, subscription: topUpSubscriptionId },
        "evt_topup_paid_retry",
      )
    ).status,
    200,
  );
  wallet = await prisma.universalCreditWallet.findUniqueOrThrow({
    where: { contractorId },
  });
  assert.deepEqual(
    [wallet.leadBalanceCredits, wallet.aiBalanceCredits],
    [4000, 1000],
  );
  assert.equal(await prisma.universalCreditTransaction.count(), 4);
  await prisma.user.update({
    where: { id: contractorId },
    data: { notifyMessageInApp: true },
  });
  assert.equal(
    (
      await send(
        "invoice.payment_failed",
        { ...topUpInvoice, status: "open", paid: false },
        "evt_topup_stale_failure",
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await prisma.contractorMonthlyCreditTopUp.findUniqueOrThrow({
        where: { id: topUp.id },
      })
    ).status,
    "active",
  );
  assert.equal(
    await prisma.notification.count({
      where: {
        userId: contractorId,
        type: "MONTHLY_CREDIT_TOP_UP_PAYMENT_FAILED",
      },
    }),
    0,
  );
  assert.equal(
    (
      await send(
        "invoice.payment_failed",
        {
          ...topUpInvoice,
          id: "in_offline_failed",
          status: "open",
          paid: false,
        },
        "evt_topup_failed",
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await prisma.contractorMonthlyCreditTopUp.findUniqueOrThrow({
        where: { id: topUp.id },
      })
    ).status,
    "past_due",
  );
  assert.equal(await prisma.universalCreditTransaction.count(), 4);
  const canceledSubscription = subscriptionFixtures[topUpSubscriptionId];
  assert.ok(canceledSubscription);
  assert.equal(
    (
      await send(
        "customer.subscription.deleted",
        canceledSubscription,
        "evt_topup_canceled",
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await prisma.contractorMonthlyCreditTopUp.findUniqueOrThrow({
        where: { id: topUp.id },
      })
    ).status,
    "canceled",
  );
  assert.equal(await prisma.universalCreditTransaction.count(), 4);
  assert.equal(
    (
      await send(
        "invoice.payment_failed",
        {
          ...topUpInvoice,
          id: "in_offline_after_cancel",
          status: "open",
          paid: false,
        },
        "evt_topup_failure_after_cancel",
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await prisma.contractorMonthlyCreditTopUp.findUniqueOrThrow({
        where: { id: topUp.id },
      })
    ).status,
    "canceled",
  );
  assert.equal(
    await prisma.notification.count({
      where: {
        userId: contractorId,
        type: "MONTHLY_CREDIT_TOP_UP_PAYMENT_FAILED",
      },
    }),
    1,
  );

  const { postUniversalCreditEntry } = await import(
    "../lib/contractor-credits"
  );
  delete process.env.STRIPE_CREDIT_REVERSAL_REVIEW_ENABLED;
  delete process.env.STRIPE_CREDIT_REVERSAL_REVIEW_DATABASE_READY;
  const refund = {
    id: "re_offline_full",
    amount: 2500,
    currency: "cad",
    payment_intent: "pi_offline_purchase",
    charge: "ch_offline_purchase",
    status: "succeeded",
  };
  assert.equal(
    (await send("refund.created", refund, "evt_review_disabled")).status,
    200,
  );
  assert.equal(
    (
      await prisma.stripeWebhookLog.findUniqueOrThrow({
        where: { eventId: "evt_review_disabled" },
      })
    ).data,
    null,
  );
  process.env.STRIPE_CREDIT_REVERSAL_REVIEW_ENABLED = "true";
  assert.equal(
    (await send("refund.created", refund, "evt_database_not_ready")).status,
    200,
  );
  assert.equal(
    (
      await prisma.stripeWebhookLog.findUniqueOrThrow({
        where: { eventId: "evt_database_not_ready" },
      })
    ).data,
    null,
  );
  process.env.STRIPE_CREDIT_REVERSAL_REVIEW_DATABASE_READY = "true";
  assert.equal(
    (await send("refund.created", refund, "evt_full_refund")).status,
    200,
  );
  assert.equal(
    (await send("refund.created", refund, "evt_full_refund")).status,
    200,
  );
  assert.equal(
    await prisma.stripeWebhookLog.count({
      where: { eventId: "evt_full_refund" },
    }),
    1,
  );
  const fullReview = await prisma.stripeWebhookLog.findUniqueOrThrow({
    where: { eventId: "evt_full_refund" },
  });
  assert.equal(fullReview.processed, false);
  assert.equal(fullReview.error, "STRIPE_CREDIT_REVERSAL_REVIEW_REQUIRED");
  assert.ok(fullReview.data);
  const fullDetails = JSON.parse(fullReview.data);
  assert.equal(fullDetails.reportedAmountCents, 2500);
  assert.equal(fullDetails.attribution, "candidate_only");
  assert.equal(fullDetails.spentCreditExposure, "unknown");
  assert.deepEqual(
    fullDetails.candidates.map(
      (candidate: { contractorId: string }) => candidate.contractorId,
    ),
    [contractorId, contractorId],
  );

  const spent = await postUniversalCreditEntry({
    contractorId,
    kind: "ai_usage",
    usageId: "offline-spent-credits",
    creditsDelta: -300,
    idempotencyKey: "offline-spent-credits",
  });
  assert.equal(spent.status, "applied");
  const otherPurchase = {
    ...purchase,
    id: "cs_offline_other",
    customer: "cus_other_offline_fixture",
    payment_intent: "pi_offline_other",
    metadata: { ...purchase.metadata, contractorId: otherId },
  };
  assert.equal(
    (
      await send(
        "checkout.session.completed",
        otherPurchase,
        "evt_other_purchase",
      )
    ).status,
    200,
  );
  const cases = [
    {
      type: "refund.created",
      id: "evt_partial",
      object: { ...refund, id: "re_partial", amount: 1000 },
    },
    {
      type: "refund.failed",
      id: "evt_refund_failed",
      object: { ...refund, id: "re_partial", amount: 1000, status: "failed" },
    },
    {
      type: "charge.refunded",
      id: "evt_charge_refunded",
      object: {
        id: "ch_offline_purchase",
        amount_refunded: 2500,
        currency: "cad",
        payment_intent: "pi_offline_purchase",
      },
    },
    {
      type: "charge.dispute.created",
      id: "evt_dispute",
      object: {
        id: "dp_offline",
        amount: 2500,
        currency: "cad",
        charge: "ch_offline_purchase",
        payment_intent: "pi_offline_purchase",
        status: "needs_response",
      },
    },
    {
      type: "charge.dispute.funds_reinstated",
      id: "evt_dispute_reinstated",
      object: {
        id: "dp_offline",
        amount: 2500,
        currency: "cad",
        charge: "ch_offline_purchase",
        payment_intent: "pi_offline_purchase",
        status: "won",
      },
    },
    {
      type: "charge.failed",
      id: "evt_charge_failed",
      object: {
        id: "ch_failed",
        amount: 2500,
        currency: "cad",
        payment_intent: "pi_unknown",
        status: "failed",
      },
    },
    {
      type: "refund.created",
      id: "evt_topup_refund",
      object: { ...refund, id: "re_topup", payment_intent: "pi_offline_topup" },
    },
  ];
  for (const item of cases) {
    assert.equal((await send(item.type, item.object, item.id)).status, 200);
    const log = await prisma.stripeWebhookLog.findUniqueOrThrow({
      where: { eventId: item.id },
    });
    assert.equal(log.error, "STRIPE_CREDIT_REVERSAL_REVIEW_REQUIRED");
    assert.ok(log.data);
    const details = JSON.parse(log.data);
    assert.equal(details.spentCreditExposure, "unknown");
    if (item.id === "evt_charge_failed") {
      assert.equal(details.attribution, "unresolved");
    } else {
      assert.ok(details.candidates.length > 0);
      assert.ok(
        details.candidates.every(
          (candidate: { contractorId: string }) =>
            candidate.contractorId === contractorId,
        ),
      );
    }
    if (item.id === "evt_charge_refunded")
      assert.equal(details.amountIsCumulative, true);
  }
  assert.equal(
    (
      await send(
        "refund.created",
        { ...refund, id: "re_invalid", amount: -1 },
        "evt_invalid_refund",
      )
    ).status,
    500,
  );
  wallet = await prisma.universalCreditWallet.findUniqueOrThrow({
    where: { contractorId },
  });
  assert.deepEqual(
    [wallet.leadBalanceCredits, wallet.aiBalanceCredits],
    [4000, 700],
  );
  const otherWallet = await prisma.universalCreditWallet.findUniqueOrThrow({
    where: { contractorId: otherId },
  });
  assert.deepEqual(
    [otherWallet.leadBalanceCredits, otherWallet.aiBalanceCredits],
    [2000, 500],
  );
  assert.equal(await prisma.universalCreditTransaction.count(), 7);

  const { markStripeCreditReversalReviewed } = await import(
    "../lib/stripe-credit-reversal-review"
  );
  const reviews = await Promise.all([
    markStripeCreditReversalReviewed({
      eventId: "evt_full_refund",
      adminId: "admin_offline_fixture",
      note: "Reviewed without changing credits",
    }),
    markStripeCreditReversalReviewed({
      eventId: "evt_full_refund",
      adminId: "admin_offline_fixture",
      note: "Reviewed without changing credits",
    }),
  ]);
  assert.deepEqual(reviews.sort(), ["not_pending", "reviewed"]);
  assert.equal(
    (await send("refund.created", refund, "evt_full_refund")).status,
    200,
  );
  const reviewedLog = await prisma.stripeWebhookLog.findUniqueOrThrow({
    where: { eventId: "evt_full_refund" },
  });
  assert.equal(reviewedLog.processed, true);
  assert.equal(reviewedLog.error, null);
  assert.ok(reviewedLog.data);
  assert.equal(
    JSON.parse(reviewedLog.data).reviewedByAdminId,
    "admin_offline_fixture",
  );
  assert.equal(
    JSON.parse(reviewedLog.data).reviewNote,
    "Reviewed without changing credits",
  );

  console.log(
    "Offline signed webhook fixtures passed: purchase, duplicate events, refund/dispute review, spent-credit safeguards, isolation, top-up paid/failure/cancellation.",
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
