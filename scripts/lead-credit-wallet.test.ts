import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  grantLeadCreditsInTransaction,
  LeadCreditWalletError,
  refundLeadCreditUnlock,
  unlockVerifiedLeadWithCredits,
} from "../lib/lead-credit-wallet";

interface WalletState {
  contractor: { id: string; role: string; isActive: boolean };
  wallet: {
    id: string;
    contractorId: string;
    purchasedBalance: number;
    promotionalBalance: number;
  } | null;
  leads: Array<{
    id: string;
    category: string;
    status: string;
    published: boolean;
    isSeeded: boolean;
    isVerified: boolean;
  }>;
  subscriptions: Array<{
    category: string;
    status: string;
    canClaimLeads: boolean;
    currentPeriodEnd: Date | null;
  }>;
  unlocks: Array<Record<string, unknown>>;
  ledger: Array<Record<string, unknown>>;
  nextId: number;
}

function createWalletDatabase(initial: Partial<WalletState> = {}) {
  let state: WalletState = {
    contractor: { id: "contractor_1", role: "contractor", isActive: true },
    wallet: {
      id: "wallet_1",
      contractorId: "contractor_1",
      purchasedBalance: 3,
      promotionalBalance: 0,
    },
    leads: [
      {
        id: "lead_1",
        category: "Plumbing",
        status: "open",
        published: true,
        isSeeded: false,
        isVerified: true,
      },
      {
        id: "lead_2",
        category: "Plumbing",
        status: "open",
        published: true,
        isSeeded: false,
        isVerified: true,
      },
    ],
    subscriptions: [],
    unlocks: [],
    ledger: [],
    nextId: 1,
    ...initial,
  };
  let queue = Promise.resolve();

  const createTransaction = (working: WalletState) => {
    const tx = {
      user: {
        findUnique: async () => working.contractor,
      },
      lead: {
        findFirst: async ({ where }: { where: { id: string } }) =>
          working.leads.find((lead) => lead.id === where.id) ?? null,
      },
      contractorSubscription: {
        findMany: async () => working.subscriptions,
      },
      leadCreditWallet: {
        findUnique: async () => working.wallet,
        create: async ({ data }: { data: { contractorId: string } }) => {
          working.wallet = {
            id: `wallet_${working.nextId++}`,
            contractorId: data.contractorId,
            purchasedBalance: 0,
            promotionalBalance: 0,
          };
          return working.wallet;
        },
        upsert: async ({ create }: { create: { contractorId: string } }) => {
          if (!working.wallet) {
            working.wallet = {
              id: `wallet_${working.nextId++}`,
              contractorId: create.contractorId,
              purchasedBalance: 0,
              promotionalBalance: 0,
            };
          }
          return working.wallet;
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: {
            id: string;
            purchasedBalance: { gte: number };
            promotionalBalance: { gte: number };
          };
          data: {
            purchasedBalance: { decrement: number };
            promotionalBalance: { decrement: number };
          };
        }) => {
          const wallet = working.wallet;
          if (
            !wallet ||
            wallet.id !== where.id ||
            wallet.purchasedBalance < where.purchasedBalance.gte ||
            wallet.promotionalBalance < where.promotionalBalance.gte
          ) {
            return { count: 0 };
          }
          wallet.purchasedBalance -= data.purchasedBalance.decrement;
          wallet.promotionalBalance -= data.promotionalBalance.decrement;
          return { count: 1 };
        },
        update: async ({
          data,
        }: {
          data: {
            purchasedBalance?: { increment: number };
            promotionalBalance?: { increment: number };
          };
        }) => {
          if (!working.wallet) throw new Error("Missing wallet");
          working.wallet.purchasedBalance +=
            data.purchasedBalance?.increment ?? 0;
          working.wallet.promotionalBalance +=
            data.promotionalBalance?.increment ?? 0;
          return working.wallet;
        },
      },
      leadCreditUnlock: {
        findUnique: async ({
          where,
        }: {
          where: { id?: string; walletId_leadId?: { leadId: string } };
        }) => {
          const unlock = working.unlocks.find((entry) =>
            where.id
              ? entry.id === where.id
              : entry.leadId === where.walletId_leadId?.leadId,
          );
          return unlock
            ? {
                ...unlock,
                wallet: { id: working.wallet?.id ?? "wallet_1" },
              }
            : null;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          if (
            working.unlocks.some(
              (unlock) =>
                unlock.walletId === data.walletId && unlock.leadId === data.leadId,
            )
          ) {
            throw new Error("Duplicate unlock fixture");
          }
          const unlock = {
            id: `unlock_${working.nextId++}`,
            status: "active",
            ...data,
          };
          working.unlocks.push(unlock);
          return unlock;
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { id: string; status: string };
          data: Record<string, unknown>;
        }) => {
          const unlock = working.unlocks.find(
            (entry) => entry.id === where.id && entry.status === where.status,
          );
          if (!unlock) return { count: 0 };
          Object.assign(unlock, data);
          return { count: 1 };
        },
      },
      leadCreditLedgerEntry: {
        findUnique: async ({ where }: { where: { idempotencyKey: string } }) => {
          const entry = working.ledger.find(
            (entry) => entry.idempotencyKey === where.idempotencyKey,
          );
          return entry
            ? {
                ...entry,
                wallet: {
                  contractorId:
                    working.wallet?.contractorId ?? "contractor_1",
                },
              }
            : null;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          if (
            working.ledger.some(
              (entry) => entry.idempotencyKey === data.idempotencyKey,
            )
          ) {
            throw new Error("Duplicate ledger fixture");
          }
          const entry = { id: `ledger_${working.nextId++}`, ...data };
          working.ledger.push(entry);
          return entry;
        },
      },
    };
    return tx;
  };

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
      const working = structuredClone(state);
      try {
        const result = await callback(
          createTransaction(working) as never,
        );
        state = working;
        return result;
      } finally {
        release();
      }
    },
    leadCreditWallet: {
      findUnique: async () => state.wallet,
    },
    leadCreditUnlock: {
      findUnique: async ({ where }: { where: { walletId_leadId: { leadId: string } } }) =>
        state.unlocks.find(
          (unlock) => unlock.leadId === where.walletId_leadId.leadId,
        ) ?? null,
    },
    snapshot: () => structuredClone(state),
  } as unknown as typeof prisma & {
    snapshot: () => WalletState;
  };

  return database;
}

async function testIncludedTradeLeadDoesNotCharge() {
  const db = createWalletDatabase({
    subscriptions: [
      {
        category: "Plumbing",
        status: "active",
        canClaimLeads: true,
        currentPeriodEnd: null,
      },
    ],
  });
  const previousCosts = process.env.LEAD_CREDIT_COSTS_JSON;
  process.env.LEAD_CREDIT_COSTS_JSON = JSON.stringify({ Plumbing: 2 });
  try {
    const result = await unlockVerifiedLeadWithCredits(
      "contractor_1",
      "lead_1",
      db,
    );
    assert.equal(result.status, "included");
    assert.equal(db.snapshot().wallet?.purchasedBalance, 3);
    assert.equal(db.snapshot().unlocks.length, 0);
  } finally {
    if (previousCosts === undefined) delete process.env.LEAD_CREDIT_COSTS_JSON;
    else process.env.LEAD_CREDIT_COSTS_JSON = previousCosts;
  }
}

async function testConcurrentDuplicateUnlockChargesOnce() {
  const db = createWalletDatabase();
  const previousCosts = process.env.LEAD_CREDIT_COSTS_JSON;
  const previousOrder = process.env.LEAD_CREDIT_SPEND_ORDER;
  process.env.LEAD_CREDIT_COSTS_JSON = JSON.stringify({ Plumbing: 2 });
  process.env.LEAD_CREDIT_SPEND_ORDER = "purchased_first";
  try {
    const results = await Promise.all([
      unlockVerifiedLeadWithCredits("contractor_1", "lead_1", db),
      unlockVerifiedLeadWithCredits("contractor_1", "lead_1", db),
    ]);
    assert.equal(db.snapshot().wallet?.purchasedBalance, 1);
    assert.equal(db.snapshot().unlocks.length, 1);
    assert.equal(db.snapshot().ledger.length, 1);
    assert.equal(results.filter((result) => result.alreadyUnlocked).length, 1);
  } finally {
    if (previousCosts === undefined) delete process.env.LEAD_CREDIT_COSTS_JSON;
    else process.env.LEAD_CREDIT_COSTS_JSON = previousCosts;
    if (previousOrder === undefined) delete process.env.LEAD_CREDIT_SPEND_ORDER;
    else process.env.LEAD_CREDIT_SPEND_ORDER = previousOrder;
  }
}

async function testChangedDisplayedPriceDoesNotCharge() {
  const db = createWalletDatabase();
  const previousCosts = process.env.LEAD_CREDIT_COSTS_JSON;
  const previousOrder = process.env.LEAD_CREDIT_SPEND_ORDER;
  process.env.LEAD_CREDIT_COSTS_JSON = JSON.stringify({ Plumbing: 2 });
  process.env.LEAD_CREDIT_SPEND_ORDER = "purchased_first";
  try {
    await assert.rejects(
      unlockVerifiedLeadWithCredits("contractor_1", "lead_1", db, 1),
      (error: unknown) =>
        error instanceof LeadCreditWalletError && error.status === 409,
    );
    assert.equal(db.snapshot().wallet?.purchasedBalance, 3);
    assert.equal(db.snapshot().unlocks.length, 0);
    assert.equal(db.snapshot().ledger.length, 0);
  } finally {
    if (previousCosts === undefined) delete process.env.LEAD_CREDIT_COSTS_JSON;
    else process.env.LEAD_CREDIT_COSTS_JSON = previousCosts;
    if (previousOrder === undefined) delete process.env.LEAD_CREDIT_SPEND_ORDER;
    else process.env.LEAD_CREDIT_SPEND_ORDER = previousOrder;
  }
}

async function testConcurrentDifferentUnlocksCannotOverspend() {
  const db = createWalletDatabase();
  const previousCosts = process.env.LEAD_CREDIT_COSTS_JSON;
  const previousOrder = process.env.LEAD_CREDIT_SPEND_ORDER;
  process.env.LEAD_CREDIT_COSTS_JSON = JSON.stringify({ Plumbing: 2 });
  process.env.LEAD_CREDIT_SPEND_ORDER = "purchased_first";
  try {
    const results = await Promise.allSettled([
      unlockVerifiedLeadWithCredits("contractor_1", "lead_1", db),
      unlockVerifiedLeadWithCredits("contractor_1", "lead_2", db),
    ]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    const rejected = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    assert.ok(rejected?.reason instanceof LeadCreditWalletError);
    assert.equal(rejected.reason.status, 402);
    assert.equal(db.snapshot().wallet?.purchasedBalance, 1);
    assert.equal(db.snapshot().unlocks.length, 1);
  } finally {
    if (previousCosts === undefined) delete process.env.LEAD_CREDIT_COSTS_JSON;
    else process.env.LEAD_CREDIT_COSTS_JSON = previousCosts;
    if (previousOrder === undefined) delete process.env.LEAD_CREDIT_SPEND_ORDER;
    else process.env.LEAD_CREDIT_SPEND_ORDER = previousOrder;
  }
}

async function testRefundRetryDoesNotInflateBalance() {
  const db = createWalletDatabase({
    wallet: {
      id: "wallet_1",
      contractorId: "contractor_1",
      purchasedBalance: 1,
      promotionalBalance: 0,
    },
    unlocks: [
      {
        id: "unlock_1",
        walletId: "wallet_1",
        leadId: "lead_1",
        creditCost: 2,
        purchasedCredits: 2,
        promotionalCredits: 0,
        status: "active",
      },
    ],
    ledger: [
      {
        id: "debit_1",
        idempotencyKey: "lead_unlock:unlock_1:purchased",
        amount: -2,
      },
    ],
  });
  const first = await refundLeadCreditUnlock(
    { unlockId: "unlock_1", reviewerId: "admin_1", reason: "fake_lead" },
    db,
  );
  const retry = await refundLeadCreditUnlock(
    { unlockId: "unlock_1", reviewerId: "admin_1", reason: "fake_lead" },
    db,
  );
  assert.equal(first.refunded, true);
  assert.equal(retry.alreadyRefunded, true);
  assert.equal(db.snapshot().wallet?.purchasedBalance, 3);
  assert.equal(
    db.snapshot().ledger.filter(
      (entry: Record<string, unknown>) => entry.reason === "refund",
    ).length,
    1,
  );
}

async function testPurchaseGrantIsIdempotent() {
  const db = createWalletDatabase({
    wallet: {
      id: "wallet_1",
      contractorId: "contractor_1",
      purchasedBalance: 0,
      promotionalBalance: 0,
    },
  });
  const grant = () =>
    db.$transaction((transaction: Prisma.TransactionClient) =>
      grantLeadCreditsInTransaction(transaction, {
        contractorId: "contractor_1",
        bucket: "purchased",
        amount: 10,
        reason: "purchase",
        idempotencyKey: "purchase:test_session",
      }),
    );
  await grant();
  const retry = await grant();
  assert.equal(retry.applied, false);
  assert.equal(db.snapshot().wallet?.purchasedBalance, 10);
  assert.equal(db.snapshot().ledger.length, 1);
}

async function run() {
  await testIncludedTradeLeadDoesNotCharge();
  await testConcurrentDuplicateUnlockChargesOnce();
  await testChangedDisplayedPriceDoesNotCharge();
  await testConcurrentDifferentUnlocksCannotOverspend();
  await testRefundRetryDoesNotInflateBalance();
  await testPurchaseGrantIsIdempotent();
  console.log("lead-credit-wallet tests passed");
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
