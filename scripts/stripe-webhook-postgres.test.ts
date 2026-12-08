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
      metadata: { contractorId, qxbProposedPlanId: "basic-services" },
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
  ) {
    const body = JSON.stringify({
      id: eventId,
      object: "event",
      livemode: false,
      type,
      data: { object },
    });
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: body,
      secret: validSignature ? process.env.STRIPE_WEBHOOK_SECRET! : "invalid",
    });
    return POST(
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
    metadata: {
      qxbCreditPurchase: "true",
      contractorId,
      priceCad: "25",
      totalCredits: "2500",
      leadCredits: "2000",
      aiCredits: "500",
    },
  };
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
    (await send("checkout.session.completed", purchase, "evt_purchase")).status,
    200,
  );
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
    (await send("invoice.payment_succeeded", invoice, "evt_plan")).status,
    200,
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

  console.log(
    "Offline signed webhook fixtures passed: signature rejection, purchase ownership/payment, duplicate grants, subscription invoice, top-up paid/failure/cancellation.",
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
