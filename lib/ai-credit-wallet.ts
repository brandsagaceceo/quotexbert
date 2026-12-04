import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isBillingFeatureEnabled } from "@/lib/billing-feature-flags";

const MAX_DATABASE_INT = 2_147_483_647;

export type AiCreditAction =
  | "contractor_assistant"
  | "contractor_estimate"
  | "contractor_visualization"
  | "autopilot";

export interface AiCreditPackage {
  id: string;
  priceId: string;
  credits: number;
}

export class AiCreditWalletError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "AiCreditWalletError";
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

function parsePositiveInteger(value: string | undefined, setting: string) {
  if (value === undefined || !/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > MAX_DATABASE_INT) {
    throw new Error(`${setting} is outside the supported range.`);
  }
  return parsed;
}

export function getAiCreditActionCosts(
  raw = process.env.CONTRACTOR_AI_ACTION_COSTS_JSON,
): Partial<Record<AiCreditAction, number>> {
  if (raw === undefined || raw.trim() === "") return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("CONTRACTOR_AI_ACTION_COSTS_JSON must contain valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("CONTRACTOR_AI_ACTION_COSTS_JSON must be a JSON object.");
  }

  const actions = new Set<AiCreditAction>([
    "contractor_assistant",
    "contractor_estimate",
    "contractor_visualization",
    "autopilot",
  ]);
  const costs: Partial<Record<AiCreditAction, number>> = {};
  for (const [action, amount] of Object.entries(parsed)) {
    if (!actions.has(action as AiCreditAction)) {
      throw new Error(`Unknown contractor AI action: ${action}.`);
    }
    if (
      typeof amount !== "number" ||
      !Number.isSafeInteger(amount) ||
      amount > MAX_DATABASE_INT ||
      amount <= 0
    ) {
      throw new Error(`AI credit cost for ${action} must be a positive integer.`);
    }
    costs[action as AiCreditAction] = amount;
  }
  return costs;
}

export function getAiCreditActionCost(
  action: AiCreditAction,
  raw = process.env.CONTRACTOR_AI_ACTION_COSTS_JSON,
) {
  return getAiCreditActionCosts(raw)[action] ?? null;
}

export function parseAiCreditPackageCatalog(
  raw = process.env.AI_CREDIT_PACKAGES_JSON,
): Record<string, AiCreditPackage> {
  if (raw === undefined || raw.trim() === "") return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("AI_CREDIT_PACKAGES_JSON must contain valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("AI_CREDIT_PACKAGES_JSON must be a JSON object.");
  }

  const packages: Record<string, AiCreditPackage> = {};
  const usedPrices = new Set<string>();
  for (const [id, value] of Object.entries(parsed)) {
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(id)) {
      throw new Error(`Invalid AI credit package identifier: ${id}.`);
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`AI credit package ${id} is incomplete.`);
    }
    const candidate = value as { priceId?: unknown; credits?: unknown };
    if (
      typeof candidate.priceId !== "string" ||
      !/^price_[A-Za-z0-9]+$/.test(candidate.priceId) ||
      typeof candidate.credits !== "number" ||
      !Number.isSafeInteger(candidate.credits) ||
      candidate.credits > MAX_DATABASE_INT ||
      candidate.credits <= 0
    ) {
      throw new Error(`AI credit package ${id} has invalid terms.`);
    }
    if (usedPrices.has(candidate.priceId)) {
      throw new Error("A Stripe Price ID cannot be assigned to multiple AI packages.");
    }
    usedPrices.add(candidate.priceId);
    packages[id] = {
      id,
      priceId: candidate.priceId,
      credits: candidate.credits,
    };
  }
  return packages;
}

export function getAiCreditPackage(packageId: string) {
  const catalog = parseAiCreditPackageCatalog();
  return Object.hasOwn(catalog, packageId) ? catalog[packageId] ?? null : null;
}

export function getAiCreditDailySpendLimit(
  raw = process.env.CONTRACTOR_AI_DAILY_SPEND_LIMIT,
) {
  return parsePositiveInteger(raw, "CONTRACTOR_AI_DAILY_SPEND_LIMIT");
}

export function getAiUsageConfiguration() {
  if (!isBillingFeatureEnabled("CONTRACTOR_AI_CREDIT_USAGE")) {
    return {
      enabled: false,
      costs: {} as Partial<Record<AiCreditAction, number>>,
      dailyLimit: null,
    };
  }
  const costs = getAiCreditActionCosts();
  const dailyLimit = getAiCreditDailySpendLimit();
  return {
    enabled:
      Object.keys(costs).length > 0 &&
      dailyLimit !== null,
    costs,
    dailyLimit,
  };
}

export async function consumeAiCredits(input: {
  contractorId: string;
  action: AiCreditAction;
  idempotencyKey: string;
  database?: typeof prisma;
}) {
  const database = input.database ?? prisma;
  if (!input.contractorId.trim() || !input.idempotencyKey.trim()) {
    throw new AiCreditWalletError(
      "A contractor and request idempotency key are required.",
      400,
    );
  }
  if (input.idempotencyKey.length > 180) {
    throw new AiCreditWalletError("The request idempotency key is too long.", 400);
  }
  if (!isBillingFeatureEnabled("CONTRACTOR_AI_CREDIT_USAGE")) {
    throw new AiCreditWalletError("Contractor AI credit usage is disabled.", 503);
  }

  const cost = getAiCreditActionCost(input.action);
  const dailyLimit = getAiCreditDailySpendLimit();
  if (cost === null || dailyLimit === null) {
    throw new AiCreditWalletError(
      "AI credit pricing and daily limits are not configured.",
      503,
    );
  }

  try {
    return await database.$transaction(
      async (transaction) => {
        const contractor = await transaction.user.findUnique({
          where: { id: input.contractorId },
          select: { id: true, role: true, isActive: true },
        });
        if (
          !contractor ||
          contractor.role !== "contractor" ||
          !contractor.isActive
        ) {
          throw new AiCreditWalletError(
            "An active contractor account is required.",
            403,
          );
        }

        const wallet = await transaction.aiCreditWallet.upsert({
          where: { contractorId: contractor.id },
          create: { contractorId: contractor.id },
          update: {},
        });
        const existing = await transaction.aiCreditLedgerEntry.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: { wallet: { select: { contractorId: true } } },
        });
        if (existing) {
          if (
            existing.wallet.contractorId !== contractor.id ||
            existing.amount !== -cost ||
            existing.reason !== "usage" ||
            existing.action !== input.action
          ) {
            throw new AiCreditWalletError(
              "The AI request key was already used for a different action.",
              409,
            );
          }
          return {
            applied: false,
            duplicate: true,
            creditsCharged: cost,
            balance: wallet.balance,
          };
        }

        const startOfDay = new Date();
        startOfDay.setUTCHours(0, 0, 0, 0);
        const dailyEntries = await transaction.aiCreditLedgerEntry.aggregate({
          where: {
            walletId: wallet.id,
            reason: { in: ["usage", "failed_action_refund"] },
            createdAt: { gte: startOfDay },
          },
          _sum: { amount: true },
        });
        const spentToday = Math.max(
          0,
          -(dailyEntries._sum.amount ?? 0),
        );
        if (spentToday + cost > dailyLimit) {
          throw new AiCreditWalletError(
            "This action would exceed your daily AI credit spending limit.",
            429,
          );
        }
        if (wallet.balance > MAX_DATABASE_INT - cost) {
          throw new AiCreditWalletError(
            "The AI wallet balance is at its supported limit.",
            409,
          );
        }

        const updated = await transaction.aiCreditWallet.updateMany({
          where: { id: wallet.id, balance: { gte: cost } },
          data: { balance: { decrement: cost } },
        });
        if (updated.count !== 1) {
          throw new AiCreditWalletError("Not enough AI credits for this action.", 402);
        }
        const updatedWallet = await transaction.aiCreditWallet.findUniqueOrThrow({
          where: { id: wallet.id },
        });
        await transaction.aiCreditLedgerEntry.create({
          data: {
            walletId: wallet.id,
            amount: -cost,
            reason: "usage",
            action: input.action,
            idempotencyKey: input.idempotencyKey,
            metadata: { dailyLimit },
          },
        });
        return {
          applied: true,
          duplicate: false,
          creditsCharged: cost,
          balance: updatedWallet.balance,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    const existing = await database.aiCreditLedgerEntry.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { wallet: { select: { contractorId: true, balance: true } } },
    });
    if (
      existing?.wallet.contractorId === input.contractorId &&
      existing.amount === -cost &&
      existing.reason === "usage" &&
      existing.action === input.action
    ) {
      return {
        applied: false,
        duplicate: true,
        creditsCharged: cost,
        balance: existing.wallet.balance,
      };
    }
    throw error;
  }
}

export async function refundFailedAiAction(input: {
  contractorId: string;
  idempotencyKey: string;
  database?: typeof prisma;
}) {
  const database = input.database ?? prisma;
  return database.$transaction(async (transaction) => {
    const charge = await transaction.aiCreditLedgerEntry.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { wallet: { select: { id: true, contractorId: true } } },
    });
    if (
      !charge ||
      charge.wallet.contractorId !== input.contractorId ||
      charge.reason !== "usage" ||
      charge.amount >= 0
    ) {
      throw new AiCreditWalletError("The AI credit charge could not be refunded.", 409);
    }

    const refundKey = `ai_credit_refund:${charge.id}`;
    const existingRefund = await transaction.aiCreditLedgerEntry.findUnique({
      where: { idempotencyKey: refundKey },
    });
    if (existingRefund) return { refunded: false, alreadyRefunded: true };

    await transaction.aiCreditWallet.update({
      where: { id: charge.wallet.id },
      data: { balance: { increment: -charge.amount } },
    });
    await transaction.aiCreditLedgerEntry.create({
      data: {
        walletId: charge.wallet.id,
        amount: -charge.amount,
        reason: "failed_action_refund",
        action: charge.action,
        idempotencyKey: refundKey,
        referenceId: charge.id,
      },
    });
    return { refunded: true, alreadyRefunded: false };
  });
}

export async function grantAiCreditsInTransaction(
  transaction: Prisma.TransactionClient,
  input: {
    contractorId: string;
    amount: number;
    idempotencyKey: string;
    purchaseId: string;
  },
) {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new AiCreditWalletError("AI credit grant must be a positive integer.", 400);
  }
  if (input.amount > MAX_DATABASE_INT) {
    throw new AiCreditWalletError("AI credit grant exceeds the supported range.", 400);
  }
  const contractor = await transaction.user.findUnique({
    where: { id: input.contractorId },
    select: { id: true, role: true, isActive: true },
  });
  if (
    !contractor ||
    contractor.role !== "contractor" ||
    !contractor.isActive
  ) {
    throw new AiCreditWalletError("An active contractor account is required.", 403);
  }
  const wallet = await transaction.aiCreditWallet.upsert({
    where: { contractorId: contractor.id },
    create: { contractorId: contractor.id },
    update: {},
  });
  const existing = await transaction.aiCreditLedgerEntry.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    if (
      existing.walletId !== wallet.id ||
      existing.amount !== input.amount ||
      existing.reason !== "purchase"
    ) {
      throw new AiCreditWalletError(
        "The AI credit grant key was already used for another transaction.",
        409,
      );
    }
    return { applied: false, balance: wallet.balance };
  }
  if (wallet.balance > MAX_DATABASE_INT - input.amount) {
    throw new AiCreditWalletError(
      "The AI wallet balance is at its supported limit.",
      409,
    );
  }
  const updated = await transaction.aiCreditWallet.update({
    where: { id: wallet.id },
    data: { balance: { increment: input.amount } },
  });
  await transaction.aiCreditLedgerEntry.create({
    data: {
      walletId: wallet.id,
      amount: input.amount,
      reason: "purchase",
      idempotencyKey: input.idempotencyKey,
      referenceId: input.purchaseId,
    },
  });
  return { applied: true, balance: updated.balance };
}

export async function getAiCreditWalletSnapshot(contractorId: string) {
  const wallet = await prisma.aiCreditWallet.findUnique({
    where: { contractorId },
    select: {
      balance: true,
      ledgerEntries: {
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          amount: true,
          reason: true,
          action: true,
          referenceId: true,
          createdAt: true,
        },
      },
    },
  });
  const purchases = await prisma.aiCreditPurchase.findMany({
    where: { contractorId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      packageId: true,
      credits: true,
      amountCents: true,
      currency: true,
      status: true,
      failureReason: true,
      paidAt: true,
      createdAt: true,
    },
  });
  return {
    balance: wallet?.balance ?? 0,
    ledgerEntries: wallet?.ledgerEntries ?? [],
    purchases,
  };
}

export function isAiCreditWalletError(
  error: unknown,
): error is AiCreditWalletError {
  return error instanceof AiCreditWalletError;
}
