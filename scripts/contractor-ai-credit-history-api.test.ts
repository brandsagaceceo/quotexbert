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

const createdAt = new Date("2026-01-15T12:00:00Z");
let queriedKinds: string[] = [];
let spendingEnabled = true;
mock("@/lib/credit-flags", {
  isAiPrepaidCreditsEnabled: () => true,
  isContractorAiCreditSpendingEnabled: () => spendingEnabled,
  isUniversalAiCreditFallbackEnabled: () => true,
  isUniversalAiCreditFallbackDatabaseReady: () => true,
  isUniversalCreditPurchasesEnabled: () => true,
});
mock("@/lib/contractor-autopilot/flags", {
  isContractorAutoPilotDatabaseReady: () => true,
});
mock("@/lib/server-auth", {
  resolveAuthUser: async () => ({
    user: { dbUserId: "contractor-1" },
  }),
});
mock("@/lib/openai-client", {
  OPENAI_MODELS: { homeownerAssistant: "advanced-model" },
});
mock("@/lib/ai-credit-meter", {
  getAiCreditMeterConfig: () => null,
  getContractorAiCreditSummary: async () => null,
  getContractorAiLifetimeSpentCredits: async () => 0,
});
mock("@/lib/prisma", {
  prisma: {
    user: {
      findUnique: async () => ({ role: "contractor", isActive: true }),
    },
    aiCreditWallet: {
      findUnique: async () => ({ id: "ai-wallet", balanceCredits: 0, entries: [] }),
    },
    contractorAutoPilotSettings: {
      findUnique: async () => ({
        dailyCreditLimit: 100,
        monthlyCreditLimit: 1_000,
        allowUniversalCreditFallback: true,
      }),
    },
    universalCreditWallet: {
      findUnique: async () => ({ id: "universal-wallet", aiBalanceCredits: 2_500 }),
    },
    universalCreditTransaction: {
      findMany: async (args: { where: { kind: { in: string[] } } }) => {
        queriedKinds = args.where.kind.in;
        return [{
          id: "purchase-1",
          kind: "purchase",
          source: "purchased",
          purpose: "ai",
          creditsDelta: 2_500,
          usageId: null,
          note: "Purchased AI credits",
          metadata: null,
          createdAt,
        }];
      },
    },
    contractorAutoPilotRun: { count: async () => 0 },
    aiCreditTransaction: { findFirst: async () => null },
  },
});

const route = require("../app/api/contractor/ai-credits/route") as typeof import("../app/api/contractor/ai-credits/route");

async function main() {
  const response = await route.GET();
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.creditPurchase.enabled, true);
  assert.ok(data.creditPurchase.packages.length > 0);
  assert.ok(queriedKinds.includes("purchase"));
  assert.equal(
    data.transactions.find((transaction: { kind: string }) => transaction.kind === "purchase")?.creditsDelta,
    2_500,
  );
  console.log("AI credit history includes AI-purpose purchase entries");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
