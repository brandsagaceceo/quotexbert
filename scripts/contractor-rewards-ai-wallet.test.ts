import assert from "node:assert/strict";
import { getLeadCreditPricing } from "../lib/lead-credit-policy";
import {
  getAiCreditActionCosts,
  parseAiCreditPackageCatalog,
  consumeAiCredits,
  refundFailedAiAction,
} from "../lib/ai-credit-wallet";
import {
  grantContractorRewardInTransaction,
} from "../lib/contractor-rewards";
import { prisma } from "../lib/prisma";

type TestEnvironment = Record<string, string | undefined>;

async function withEnv<T>(
  values: TestEnvironment,
  callback: () => Promise<T> | T,
): Promise<T> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await callback();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function createRewardTransaction() {
  const state = {
    wallet: {
      id: "lead-wallet-1",
      contractorId: "contractor-1",
      purchasedBalance: 0,
      promotionalBalance: 0,
    },
    ledger: [] as Array<Record<string, any>>,
  };
  const transaction = {
    user: {
      findUnique: async () => ({
        id: "contractor-1",
        role: "contractor",
        isActive: true,
      }),
    },
    contractorProfile: {
      findUnique: async () => ({
        companyName: "Example Renovations",
        trade: "Plumbing",
        bio: "Licensed plumbing services",
        city: "Toronto",
        phone: "416-555-0100",
        profilePhoto: "https://example.invalid/profile.jpg",
      }),
    },
    leadCreditWallet: {
      upsert: async () => state.wallet,
      update: async ({
        data,
      }: {
        data: { promotionalBalance?: { increment: number } };
      }) => {
        state.wallet.promotionalBalance +=
          data.promotionalBalance?.increment ?? 0;
        return state.wallet;
      },
    },
    leadCreditLedgerEntry: {
      findUnique: async ({ where }: { where: { idempotencyKey: string } }) => {
        const entry = state.ledger.find(
          (candidate) =>
            candidate.idempotencyKey === where.idempotencyKey,
        );
        return entry
          ? {
              ...entry,
              wallet: { contractorId: state.wallet.contractorId },
            }
          : null;
      },
      create: async ({ data }: { data: Record<string, any> }) => {
        const entry = { id: `reward-${state.ledger.length + 1}`, ...data };
        state.ledger.push(entry);
        return entry;
      },
    },
  };
  return {
    transaction: transaction as never,
    snapshot: () => structuredClone(state),
  };
}

function createAiCreditDatabase(initialBalance: number) {
  const state = {
    wallet: {
      id: "ai-wallet-1",
      contractorId: "contractor-1",
      balance: initialBalance,
    },
    ledger: [] as Array<Record<string, any>>,
    nextId: 1,
  };
  let queue = Promise.resolve();
  const createTransaction = () => ({
    user: {
      findUnique: async () => ({
        id: "contractor-1",
        role: "contractor",
        isActive: true,
      }),
    },
    aiCreditWallet: {
      upsert: async () => state.wallet,
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; balance: { gte: number } };
        data: { balance: { decrement: number } };
      }) => {
        if (
          state.wallet.id !== where.id ||
          state.wallet.balance < where.balance.gte
        ) {
          return { count: 0 };
        }
        state.wallet.balance -= data.balance.decrement;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => state.wallet,
      update: async ({
        data,
      }: {
        data: { balance: { increment: number } };
      }) => {
        state.wallet.balance += data.balance.increment;
        return state.wallet;
      },
    },
    aiCreditLedgerEntry: {
      findUnique: async ({ where }: { where: { idempotencyKey: string } }) => {
        const entry = state.ledger.find(
          (candidate) =>
            candidate.idempotencyKey === where.idempotencyKey,
        );
        return entry
          ? {
              ...entry,
              wallet: {
                id: state.wallet.id,
                contractorId: state.wallet.contractorId,
                balance: state.wallet.balance,
              },
            }
          : null;
      },
      aggregate: async ({
        where,
      }: {
        where: {
          walletId: string;
          reason: { in: string[] };
          createdAt: { gte: Date };
        };
      }) => ({
        _sum: {
          amount: state.ledger
            .filter(
              (entry) =>
                entry.walletId === where.walletId &&
                where.reason.in.includes(entry.reason) &&
                entry.createdAt >= where.createdAt.gte,
            )
            .reduce((sum, entry) => sum + entry.amount, 0),
        },
      }),
      create: async ({ data }: { data: Record<string, any> }) => {
        if (
          state.ledger.some(
            (entry) => entry.idempotencyKey === data.idempotencyKey,
          )
        ) {
          throw new Error("Duplicate test ledger key");
        }
        const entry = {
          id: `ai-ledger-${state.nextId++}`,
          createdAt: new Date(),
          ...data,
        };
        state.ledger.push(entry);
        return entry;
      },
    },
  });
  const database = {
    $transaction: async <T>(
      callback: (transaction: never) => Promise<T>,
    ): Promise<T> => {
      const previous = queue;
      let release = () => {};
      queue = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      const snapshot = structuredClone(state);
      try {
        return await callback(createTransaction() as never);
      } catch (error) {
        state.wallet = snapshot.wallet;
        state.ledger = snapshot.ledger;
        state.nextId = snapshot.nextId;
        throw error;
      } finally {
        release();
      }
    },
    aiCreditLedgerEntry: {
      findUnique: async ({ where }: { where: { idempotencyKey: string } }) => {
        const entry = state.ledger.find(
          (candidate) =>
            candidate.idempotencyKey === where.idempotencyKey,
        );
        return entry
          ? {
              ...entry,
              wallet: {
                id: state.wallet.id,
                contractorId: state.wallet.contractorId,
                balance: state.wallet.balance,
              },
            }
          : null;
      },
    },
    snapshot: () => structuredClone(state),
  };
  return database as unknown as typeof prisma & {
    snapshot: () => typeof state;
  };
}

async function testLeadAgingDiscounts() {
  const base = {
    category: "Plumbing",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    isVerified: true,
    now: new Date("2026-03-15T00:00:00.000Z"),
    rawCosts: JSON.stringify({ Plumbing: 10 }),
    rawDiscounts: JSON.stringify([
      { ageDays: 30, discountPercent: 10 },
      { ageDays: 60, discountPercent: 50 },
      { ageDays: 90, discountPercent: 50 },
    ]),
    rewardsEnabled: true,
  };
  assert.deepEqual(getLeadCreditPricing(base), {
    baseCost: 10,
    cost: 5,
    discountPercent: 50,
  });
  assert.deepEqual(
    getLeadCreditPricing({ ...base, isVerified: false }),
    { baseCost: 10, cost: 10, discountPercent: 0 },
  );
  assert.deepEqual(
    getLeadCreditPricing({ ...base, rewardsEnabled: false }),
    { baseCost: 10, cost: 10, discountPercent: 0 },
  );
  assert.throws(() =>
    getLeadCreditPricing({
      ...base,
      rawDiscounts: JSON.stringify([
        { ageDays: 60, discountPercent: 10 },
        { ageDays: 30, discountPercent: 20 },
      ]),
    }),
  );
}

async function testRewardClaimsAreLimitedAndIdempotent() {
  const mock = createRewardTransaction();
  await withEnv(
    {
      CONTRACTOR_REWARDS_ENABLED: "true",
      CONTRACTOR_REWARDS_LIVE_APPROVED: "true",
      CONTRACTOR_REWARD_CREDITS_JSON: JSON.stringify({ daily_activity: 3 }),
      MAX_CONTRACTOR_REWARD_CREDITS_PER_GRANT: "5",
    },
    async () => {
      const disabled = createRewardTransaction();
      await withEnv({ CONTRACTOR_REWARDS_ENABLED: undefined }, async () => {
        const result = await grantContractorRewardInTransaction(
          disabled.transaction,
          {
            contractorId: "contractor-1",
            type: "daily_activity",
            now: new Date("2026-12-03T17:00:00.000Z"),
          },
        );
        assert.equal(result.disabled, true);
        assert.equal(disabled.snapshot().wallet.promotionalBalance, 0);
      });

      const first = await grantContractorRewardInTransaction(
        mock.transaction,
        {
          contractorId: "contractor-1",
          type: "daily_activity",
          now: new Date("2026-12-03T17:00:00.000Z"),
        },
      );
      const duplicate = await grantContractorRewardInTransaction(
        mock.transaction,
        {
          contractorId: "contractor-1",
          type: "daily_activity",
          now: new Date("2026-12-03T23:00:00.000Z"),
        },
      );
      assert.equal(first.applied, true);
      assert.equal(duplicate.applied, false);
      assert.equal(mock.snapshot().wallet.promotionalBalance, 3);
      assert.equal(mock.snapshot().ledger.length, 1);
    },
  );
}

async function testAiCreditSpendRefundAndLimits() {
  const database = createAiCreditDatabase(4);
  await withEnv(
    {
      CONTRACTOR_AI_CREDIT_USAGE_ENABLED: "true",
      CONTRACTOR_AI_CREDIT_USAGE_LIVE_APPROVED: "true",
      CONTRACTOR_AI_ACTION_COSTS_JSON: JSON.stringify({
        contractor_assistant: 2,
        autopilot: 2,
      }),
      CONTRACTOR_AI_DAILY_SPEND_LIMIT: "3",
    },
    async () => {
      const charge = await consumeAiCredits({
        contractorId: "contractor-1",
        action: "contractor_assistant",
        idempotencyKey: "assistant-request-001",
        database,
      });
      assert.equal(charge.applied, true);
      assert.equal(charge.balance, 2);

      const duplicate = await consumeAiCredits({
        contractorId: "contractor-1",
        action: "contractor_assistant",
        idempotencyKey: "assistant-request-001",
        database,
      });
      assert.equal(duplicate.duplicate, true);
      assert.equal(database.snapshot().wallet.balance, 2);

      await assert.rejects(
        consumeAiCredits({
          contractorId: "contractor-1",
          action: "autopilot",
          idempotencyKey: "assistant-request-002",
          database,
        }),
        (error: unknown) =>
          error instanceof Error && "status" in error && error.status === 429,
      );

      const refund = await refundFailedAiAction({
        contractorId: "contractor-1",
        idempotencyKey: "assistant-request-001",
        database,
      });
      const duplicateRefund = await refundFailedAiAction({
        contractorId: "contractor-1",
        idempotencyKey: "assistant-request-001",
        database,
      });
      assert.equal(refund.refunded, true);
      assert.equal(duplicateRefund.alreadyRefunded, true);
      assert.equal(database.snapshot().wallet.balance, 4);

      const retry = await consumeAiCredits({
        contractorId: "contractor-1",
        action: "autopilot",
        idempotencyKey: "assistant-request-003",
        database,
      });
      assert.equal(retry.applied, true);
      assert.equal(retry.balance, 2);
    },
  );
}

async function main() {
  assert.deepEqual(
    getAiCreditActionCosts(
      JSON.stringify({ contractor_assistant: 2, autopilot: 2 }),
    ),
    { contractor_assistant: 2, autopilot: 2 },
  );
  assert.throws(() =>
    getAiCreditActionCosts(JSON.stringify({ unknown_action: 1 })),
  );
  assert.deepEqual(
    parseAiCreditPackageCatalog(
      JSON.stringify({ test_pack: { priceId: "price_test123", credits: 5 } }),
    ),
    { test_pack: { id: "test_pack", priceId: "price_test123", credits: 5 } },
  );
  await testLeadAgingDiscounts();
  await testRewardClaimsAreLimitedAndIdempotent();
  await testAiCreditSpendRefundAndLimits();
  console.log("Contractor rewards and AI credit wallet tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
