import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { NextRequest } from "next/server";

async function main() {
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

  process.env.STRIPE_SECRET_KEY = "sk_test_offline_fixture_not_a_credential";
  process.env.STRIPE_WEBHOOK_SECRET = randomBytes(32).toString("hex");
  delete process.env.CONTRACTOR_MONTHLY_CREDIT_TOPUPS_DATABASE_READY;
  delete process.env.SUBSCRIPTION_CREDIT_GRANTS_ENABLED;
  const { prisma } = await import("../lib/prisma");
  const { getStripe } = await import("../lib/stripe");
  const stripe = getStripe();
  const { POST } = await import("../app/api/webhooks/stripe/route");

  let userUpdates = 0;
  let topUpUpdates = 0;
  let subscriptionLookups = 0;
  Object.defineProperty(prisma, "$executeRaw", { value: async () => 1 });
  Object.defineProperty(prisma, "stripeWebhookLog", {
    value: {
      findUniqueOrThrow: async () => ({ type: currentType, processed: false }),
      update: async () => ({}),
    },
  });
  Object.defineProperty(prisma, "$transaction", {
    value: async (callback: (tx: object) => Promise<unknown>) =>
      callback({
        $executeRaw: async () => 1,
        user: prisma.user,
        contractorSubscription: prisma.contractorSubscription,
      }),
  });
  Object.defineProperty(prisma, "user", {
    value: {
      updateMany: async () => {
        userUpdates++;
        return { count: 1 };
      },
      findFirst: async ({
        where,
      }: {
        where: { stripeSubscriptionId: string };
      }) =>
        where.stripeSubscriptionId === "sub_legacy" ? { id: "legacy" } : null,
    },
  });
  Object.defineProperty(prisma, "contractorSubscription", {
    value: {
      updateMany: async () => ({ count: 1 }),
      findFirst: async () => null,
      findMany: async () => [],
    },
  });
  Object.defineProperty(prisma, "contractorMonthlyCreditTopUp", {
    value: {
      updateMany: async () => {
        topUpUpdates++;
        return { count: 0 };
      },
      findMany: async () => [],
    },
  });
  Object.defineProperty(stripe.subscriptions, "retrieve", {
    value: async (id: string) => {
      subscriptionLookups++;
      if (id === "sub_unknown") throw new Error("STRIPE_LOOKUP_FAILED");
      return {
        id,
        metadata: {
          qxbMonthlyCreditTopUp: id === "sub_topup" ? "true" : "false",
        },
      };
    },
  });

  let currentType = "";
  async function send(type: string, object: object) {
    currentType = type;
    const body = JSON.stringify({
      id: `evt_${randomBytes(12).toString("hex")}`,
      type,
      livemode: false,
      data: { object },
    });
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: body,
      secret: process.env.STRIPE_WEBHOOK_SECRET!,
    });
    return POST(
      new NextRequest("http://localhost/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": signature },
        body,
      }),
    );
  }

  const subscription = {
    id: "sub_legacy",
    status: "active",
    metadata: {},
    current_period_start: 1790000000,
    current_period_end: 1791000000,
    cancel_at_period_end: false,
  };
  assert.equal(
    (await send("customer.subscription.updated", subscription)).status,
    200,
  );
  assert.equal(userUpdates, 1);
  assert.equal(
    (await send("customer.subscription.deleted", subscription)).status,
    200,
  );
  for (const type of ["invoice.payment_succeeded", "invoice.payment_failed"]) {
    assert.equal(
      (
        await send(type, {
          id: "in_legacy",
          customer: "cus_fixture",
          subscription: subscription.id,
        })
      ).status,
      200,
    );
  }
  assert.equal(topUpUpdates, 0);
  assert.equal(subscriptionLookups, 0);

  const topUp = {
    ...subscription,
    id: "sub_topup",
    metadata: { qxbMonthlyCreditTopUp: "true" },
  };
  for (const type of [
    "customer.subscription.updated",
    "customer.subscription.deleted",
  ]) {
    assert.equal((await send(type, topUp)).status, 500);
  }
  for (const subscriptionId of ["sub_topup", "sub_unknown"]) {
    assert.equal(
      (
        await send("invoice.payment_succeeded", {
          id: "in_fixture",
          customer: "cus_fixture",
          subscription: subscriptionId,
        })
      ).status,
      500,
    );
  }

  process.env.CONTRACTOR_MONTHLY_CREDIT_TOPUPS_DATABASE_READY = "true";
  assert.equal(
    (await send("customer.subscription.updated", topUp)).status,
    200,
  );
  assert.equal(topUpUpdates, 1);
  console.log("Stripe webhook top-up isolation tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
