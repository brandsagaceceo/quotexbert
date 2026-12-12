import assert from "node:assert/strict";

const Module = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new Module(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let enabled = false;
let aiSpendingEnabled = true;
let universalAiFallbackEnabled = true;
let contractorSettingsReady = true;
let contractorAllowsFallback = true;
let createArguments: unknown[] = [];
mock("@/lib/credit-flags", {
  isUniversalCreditPurchasesEnabled: () => enabled,
  isContractorAiCreditSpendingEnabled: () => aiSpendingEnabled,
  isUniversalAiCreditFallbackEnabled: () => universalAiFallbackEnabled,
});
mock("@/lib/contractor-autopilot/flags", {
  isContractorAutoPilotDatabaseReady: () => contractorSettingsReady,
});
mock("@/lib/proposed-contractor-plans", {
  PROPOSED_UNIVERSAL_CREDIT_PACKAGES: [{ priceCad: 25, credits: 2_500 }],
});
mock("@/lib/server-auth", {
  resolveAuthUser: async () => ({
    user: { dbUserId: "contractor-1", email: "test@example.com", name: "Test" },
  }),
});
mock("@/lib/prisma", {
  prisma: {
    user: {
      findUnique: async () => ({
        id: "contractor-1",
        role: "contractor",
        isActive: true,
        billing: null,
      }),
      update: async () => ({}),
    },
    contractorBilling: { upsert: async () => ({}) },
    contractorAutoPilotSettings: {
      findUnique: async () => ({
        allowUniversalCreditFallback: contractorAllowsFallback,
      }),
    },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        user: { update: async () => ({}) },
        contractorBilling: { upsert: async () => ({}) },
      }),
  },
});
mock("@/lib/stripe", {
  stripe: {
    checkout: {
      sessions: {
        create: async (...args: unknown[]) => {
          createArguments = args;
          return { url: "https://checkout.stripe.test/session" };
        },
      },
    },
  },
});
mock("@/lib/stripe-customer-ownership", {
  contractorStripeCustomerCallbacks: () => ({}),
  resolveOwnedStripeCustomerId: async () => "cus_test",
  StripeCustomerOwnershipError: class StripeCustomerOwnershipError extends Error {},
});
const route = require("../app/api/contractor/universal-credit-purchases/checkout/route") as typeof import("../app/api/contractor/universal-credit-purchases/checkout/route");

const requestId = "550e8400-e29b-41d4-a716-446655440000";
function request(body: unknown, key = requestId) {
  return new Request("http://localhost/api/contractor/universal-credit-purchases/checkout", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function main() {
  let response = await route.POST(request({
    priceCad: 25, leadCredits: 0, aiCredits: 2_500, consent: true,
  }));
  assert.equal(response.status, 503);

  enabled = true;
  aiSpendingEnabled = false;
  response = await route.POST(request({
    priceCad: 25, leadCredits: 0, aiCredits: 2_500, consent: true,
  }));
  assert.equal(response.status, 503);

  aiSpendingEnabled = true;
  universalAiFallbackEnabled = false;
  response = await route.POST(request({
    priceCad: 25, leadCredits: 0, aiCredits: 2_500, consent: true,
  }));
  assert.equal(response.status, 503);
  universalAiFallbackEnabled = true;
  contractorSettingsReady = false;
  response = await route.POST(request({
    priceCad: 25, leadCredits: 0, aiCredits: 2_500, consent: true,
  }));
  assert.equal(response.status, 503);
  contractorSettingsReady = true;
  contractorAllowsFallback = false;
  response = await route.POST(request({
    priceCad: 25, leadCredits: 0, aiCredits: 2_500, consent: true,
  }));
  assert.equal(response.status, 403);
  contractorAllowsFallback = true;
  response = await route.POST(request({
    priceCad: 25, leadCredits: 0, aiCredits: 2_500, consent: false,
  }));
  assert.equal(response.status, 400);
  response = await route.POST(request({
    priceCad: 25, leadCredits: 0, aiCredits: 2_500, consent: true,
  }, ""));
  assert.equal(response.status, 400);

  response = await route.POST(request({
    priceCad: 25, leadCredits: 0, aiCredits: 2_500, consent: true,
  }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).checkoutUrl, "https://checkout.stripe.test/session");
  const [parameters, options] = createArguments as [
    Record<string, unknown>,
    { idempotencyKey: string },
  ];
  assert.equal(options.idempotencyKey, requestId);
  assert.equal("payment_method_types" in parameters, false);
  assert.deepEqual(parameters.metadata, {
    qxbCreditPurchase: "true",
    contractorId: "contractor-1",
    priceCad: "25",
    totalCredits: "2500",
    leadCredits: "0",
    aiCredits: "2500",
  });
  console.log("AI-only checkout remains gated and idempotent");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
