import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isBillingFeatureEnabled } from "@/lib/billing-feature-flags";
import { hasClaimableCategoryEntitlement } from "@/lib/subscription-access";
import {
  allocateLeadCreditDebit,
  getLeadCreditPricing,
  getLeadCreditSpendOrder,
  getPromotionalCreditGrantCap,
  type LeadCreditBucket,
} from "@/lib/lead-credit-policy";

export class LeadCreditWalletError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "LeadCreditWalletError";
  }
}

type CreditGrantReason =
  | "purchase"
  | "promotional_grant"
  | "reward_grant"
  | "refund"
  | "adjustment";

export interface GrantLeadCreditsInput {
  contractorId: string;
  bucket: LeadCreditBucket;
  amount: number;
  reason: CreditGrantReason;
  idempotencyKey: string;
  referenceId?: string;
  metadata?: Prisma.InputJsonValue;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

function validateGrant(input: GrantLeadCreditsInput) {
  if (!input.contractorId.trim()) {
    throw new LeadCreditWalletError("A contractor account is required.", 400);
  }
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new LeadCreditWalletError(
      "Credit amount must be a positive integer.",
      400,
    );
  }
  if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 180) {
    throw new LeadCreditWalletError(
      "A valid credit idempotency key is required.",
      400,
    );
  }
  if (
    (input.reason === "purchase" && input.bucket !== "purchased") ||
    (["promotional_grant", "reward_grant"].includes(input.reason) &&
      input.bucket !== "promotional")
  ) {
    throw new LeadCreditWalletError(
      "Credit grant reason does not match its wallet bucket.",
      400,
    );
  }
  if (input.reason === "promotional_grant") {
    if (!isBillingFeatureEnabled("LEAD_PROMOTIONAL_GRANTS")) {
      throw new LeadCreditWalletError(
        "Promotional credit grants are disabled.",
        503,
      );
    }
    const cap = getPromotionalCreditGrantCap();
    if (cap === null) {
      throw new LeadCreditWalletError(
        "Promotional credit grants are not configured.",
        503,
      );
    }
    if (input.amount > cap) {
      throw new LeadCreditWalletError(
        "Promotional credit grant exceeds its configured cap.",
        400,
      );
    }
  }
  if (input.reason === "reward_grant") {
    if (!isBillingFeatureEnabled("CONTRACTOR_REWARDS")) {
      throw new LeadCreditWalletError(
        "Contractor rewards are disabled.",
        503,
      );
    }
    const rawCap = process.env.MAX_CONTRACTOR_REWARD_CREDITS_PER_GRANT;
    const cap =
      rawCap && /^[1-9]\d*$/.test(rawCap)
        ? Number(rawCap)
        : null;
    if (!cap || !Number.isSafeInteger(cap)) {
      throw new LeadCreditWalletError(
        "Contractor reward limits are not configured.",
        503,
      );
    }
    if (input.amount > cap) {
      throw new LeadCreditWalletError(
        "Contractor reward exceeds its configured cap.",
        400,
      );
    }
  }
}

function isMatchingGrant(
  existing: {
    amount: number;
    bucket: string;
    reason: string;
    wallet: { contractorId: string | null };
  },
  input: GrantLeadCreditsInput,
): boolean {
  return (
    existing.wallet.contractorId === input.contractorId &&
    existing.amount === input.amount &&
    existing.bucket === input.bucket &&
    existing.reason === input.reason
  );
}

export async function grantLeadCreditsInTransaction(
  transaction: Prisma.TransactionClient,
  input: GrantLeadCreditsInput,
) {
  validateGrant(input);
  const contractor = await transaction.user.findUnique({
    where: { id: input.contractorId },
    select: { id: true, role: true, isActive: true },
  });
  if (!contractor || contractor.role !== "contractor" || !contractor.isActive) {
    throw new LeadCreditWalletError(
      "An active contractor account is required.",
      403,
    );
  }

  const wallet = await transaction.leadCreditWallet.upsert({
    where: { contractorId: contractor.id },
    create: { contractorId: contractor.id },
    update: {},
  });
  const existing = await transaction.leadCreditLedgerEntry.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: { wallet: { select: { contractorId: true } } },
  });
  if (existing) {
    if (!isMatchingGrant(existing, input)) {
      throw new LeadCreditWalletError(
        "The credit idempotency key was already used for a different transaction.",
        409,
      );
    }
    return { applied: false, wallet };
  }

  const currentBalance =
    input.bucket === "purchased"
      ? wallet.purchasedBalance
      : wallet.promotionalBalance;
  if (currentBalance > 2_147_483_647 - input.amount) {
    throw new LeadCreditWalletError(
      "The lead credit balance is at its supported limit.",
      409,
    );
  }
  const updatedWallet = await transaction.leadCreditWallet.update({
    where: { id: wallet.id },
    data:
      input.bucket === "purchased"
        ? { purchasedBalance: { increment: input.amount } }
        : { promotionalBalance: { increment: input.amount } },
  });
  await transaction.leadCreditLedgerEntry.create({
    data: {
      walletId: wallet.id,
      bucket: input.bucket,
      amount: input.amount,
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
      ...(input.referenceId === undefined
        ? {}
        : { referenceId: input.referenceId }),
      ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
    },
  });

  return { applied: true, wallet: updatedWallet };
}

export async function grantLeadCredits(input: GrantLeadCreditsInput) {
  validateGrant(input);

  try {
    return await prisma.$transaction((transaction) =>
      grantLeadCreditsInTransaction(transaction, input),
    );
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;

    const existing = await prisma.leadCreditLedgerEntry.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { wallet: true },
    });
    if (existing && isMatchingGrant(existing, input)) {
      return { applied: false, wallet: existing.wallet };
    }
    throw error;
  }
}

export async function unlockVerifiedLeadWithCredits(
  contractorId: string,
  leadId: string,
  database: typeof prisma = prisma,
  expectedCost?: number,
) {
  if (!contractorId.trim() || !leadId.trim()) {
    throw new LeadCreditWalletError("A contractor and lead are required.", 400);
  }

  try {
    return await database.$transaction(async (transaction) => {
      const contractor = await transaction.user.findUnique({
        where: { id: contractorId },
        select: { id: true, role: true, isActive: true },
      });
      if (
        !contractor ||
        contractor.role !== "contractor" ||
        !contractor.isActive
      ) {
        throw new LeadCreditWalletError(
          "An active contractor account is required.",
          403,
        );
      }

      const lead = await transaction.lead.findFirst({
        where: {
          id: leadId,
          published: true,
          status: { in: ["open", "reviewing", "claimed"] },
          isSeeded: false,
        },
        select: {
          id: true,
          category: true,
          homeownerId: true,
          isVerified: true,
          createdAt: true,
          status: true,
        },
      });
      if (!lead) {
        throw new LeadCreditWalletError(
          "This lead is not available for credit unlock.",
          404,
        );
      }
      if (lead.homeownerId === contractor.id) {
        throw new LeadCreditWalletError(
          "You cannot unlock your own job.",
          403,
        );
      }

      const subscriptions = await transaction.contractorSubscription.findMany({
        where: {
          contractorId: contractor.id,
          status: { in: ["active", "trialing"] },
          canClaimLeads: true,
          OR: [
            { currentPeriodEnd: null },
            { currentPeriodEnd: { gte: new Date() } },
          ],
        },
        select: {
          category: true,
          status: true,
          canClaimLeads: true,
          currentPeriodEnd: true,
        },
      });
      if (hasClaimableCategoryEntitlement(subscriptions, lead.category)) {
        return { status: "included" as const, creditsCharged: 0 };
      }
      if (lead.status !== "open" || !lead.isVerified) {
        throw new LeadCreditWalletError(
          "Only verified, open leads can be unlocked with credits.",
          404,
        );
      }

      const currentWallet = await transaction.leadCreditWallet.findUnique({
        where: { contractorId: contractor.id },
      });
      const previousUnlock = currentWallet
        ? await transaction.leadCreditUnlock.findUnique({
            where: {
              walletId_leadId: { walletId: currentWallet.id, leadId: lead.id },
            },
          })
        : null;
      if (previousUnlock) {
        if (previousUnlock.status !== "active") {
          throw new LeadCreditWalletError(
            "This lead was previously unlocked and refunded; contact support before trying again.",
            409,
          );
        }
        return {
          status: "unlocked" as const,
          creditsCharged: previousUnlock.creditCost,
          purchasedCredits: previousUnlock.purchasedCredits,
          promotionalCredits: previousUnlock.promotionalCredits,
          alreadyUnlocked: true,
        };
      }

      const pricing = getLeadCreditPricing({
        category: lead.category,
        createdAt: lead.createdAt,
        isVerified: lead.isVerified,
      });
      const cost = pricing.cost;
      if (cost === null) {
        throw new LeadCreditWalletError(
          "Lead credit pricing is not configured for this trade.",
          503,
        );
      }
      if (
        expectedCost !== undefined &&
        (!Number.isSafeInteger(expectedCost) || expectedCost !== cost)
      ) {
        throw new LeadCreditWalletError(
          "The lead credit price changed. Refresh the job board before unlocking.",
          409,
        );
      }
      const spendOrder = getLeadCreditSpendOrder();
      if (!spendOrder) {
        throw new LeadCreditWalletError(
          "Lead credit spending is not configured.",
          503,
        );
      }

      const wallet =
        currentWallet ??
        (await transaction.leadCreditWallet.create({
          data: { contractorId: contractor.id },
        }));
      const debit = allocateLeadCreditDebit(
        {
          purchased: wallet.purchasedBalance,
          promotional: wallet.promotionalBalance,
        },
        cost,
        spendOrder,
      );
      if (!debit) {
        throw new LeadCreditWalletError("Insufficient lead credits.", 402);
      }

      const updated = await transaction.leadCreditWallet.updateMany({
        where: {
          id: wallet.id,
          purchasedBalance: { gte: debit.purchased },
          promotionalBalance: { gte: debit.promotional },
        },
        data: {
          purchasedBalance: { decrement: debit.purchased },
          promotionalBalance: { decrement: debit.promotional },
        },
      });
      if (updated.count !== 1) {
        throw new LeadCreditWalletError(
          "Lead credit balance changed; retry the unlock.",
          409,
        );
      }

      const unlock = await transaction.leadCreditUnlock.create({
        data: {
          walletId: wallet.id,
          leadId: lead.id,
          creditCost: cost,
          purchasedCredits: debit.purchased,
          promotionalCredits: debit.promotional,
        },
      });

      for (const [bucket, amount] of Object.entries(debit) as [
        LeadCreditBucket,
        number,
      ][]) {
        if (amount === 0) continue;
        await transaction.leadCreditLedgerEntry.create({
          data: {
            walletId: wallet.id,
            bucket,
            amount: -amount,
            reason: "lead_unlock",
            idempotencyKey: `lead_unlock:${unlock.id}:${bucket}`,
            referenceId: unlock.id,
            metadata: { leadId: lead.id },
          },
        });
      }

      return {
        status: "unlocked" as const,
        creditsCharged: cost,
        purchasedCredits: debit.purchased,
        promotionalCredits: debit.promotional,
        alreadyUnlocked: false,
      };
    });
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;

    const wallet = await database.leadCreditWallet.findUnique({
      where: { contractorId },
      select: { id: true },
    });
    if (!wallet) throw error;
    const existing = await database.leadCreditUnlock.findUnique({
      where: { walletId_leadId: { walletId: wallet.id, leadId } },
    });
    if (!existing || existing.status !== "active") throw error;
    return {
      status: "unlocked" as const,
      creditsCharged: existing.creditCost,
      purchasedCredits: existing.purchasedCredits,
      promotionalCredits: existing.promotionalCredits,
      alreadyUnlocked: true,
    };
  }
}

export async function refundLeadCreditUnlock(input: {
  unlockId: string;
  reviewerId: string;
  reason: string;
}, database: typeof prisma = prisma) {
  if (!input.unlockId.trim() || !input.reviewerId.trim() || !input.reason.trim()) {
    throw new LeadCreditWalletError(
      "An unlock, reviewer, and refund reason are required.",
      400,
    );
  }

  return database.$transaction(async (transaction) => {
    const unlock = await transaction.leadCreditUnlock.findUnique({
      where: { id: input.unlockId },
      include: { wallet: { select: { id: true } } },
    });
    if (!unlock) {
      throw new LeadCreditWalletError("Lead unlock not found.", 404);
    }
    if (unlock.status !== "active") {
      if (unlock.status === "refunded") {
        return { refunded: false, alreadyRefunded: true };
      }
      throw new LeadCreditWalletError(
        "This lead unlock cannot be refunded in its current state.",
        409,
      );
    }

    const updated = await transaction.leadCreditUnlock.updateMany({
      where: { id: unlock.id, status: "active" },
      data: {
        status: "refunded",
        refundedAt: new Date(),
        refundReason: input.reason.trim(),
        refundReviewedById: input.reviewerId,
      },
    });
    if (updated.count !== 1) {
      const current = await transaction.leadCreditUnlock.findUnique({
        where: { id: unlock.id },
        select: { status: true },
      });
      if (current?.status === "refunded") {
        return { refunded: false, alreadyRefunded: true };
      }
      throw new LeadCreditWalletError(
        "The lead unlock changed during review; retry the refund.",
        409,
      );
    }

    const wallet = await transaction.leadCreditWallet.update({
      where: { id: unlock.wallet.id },
      data: {
        purchasedBalance: { increment: unlock.purchasedCredits },
        promotionalBalance: { increment: unlock.promotionalCredits },
      },
    });
    for (const [bucket, amount] of [
      ["purchased", unlock.purchasedCredits],
      ["promotional", unlock.promotionalCredits],
    ] as const) {
      if (amount === 0) continue;
      await transaction.leadCreditLedgerEntry.create({
        data: {
          walletId: wallet.id,
          bucket,
          amount,
          reason: "refund",
          idempotencyKey: `lead_unlock_refund:${unlock.id}:${bucket}`,
          referenceId: unlock.id,
          metadata: { reviewedById: input.reviewerId },
        },
      });
    }
    return { refunded: true, alreadyRefunded: false };
  });
}

export async function getLeadCreditBalances(contractorId: string) {
  if (!contractorId.trim()) {
    throw new LeadCreditWalletError("A contractor account is required.", 400);
  }
  const wallet = await prisma.leadCreditWallet.findUnique({
    where: { contractorId },
    select: {
      purchasedBalance: true,
      promotionalBalance: true,
    },
  });
  return wallet ?? { purchasedBalance: 0, promotionalBalance: 0 };
}

export async function getLeadCreditWalletSnapshot(contractorId: string) {
  if (!contractorId.trim()) {
    throw new LeadCreditWalletError("A contractor account is required.", 400);
  }
  const wallet = await prisma.leadCreditWallet.findUnique({
    where: { contractorId },
    select: {
      id: true,
      purchasedBalance: true,
      promotionalBalance: true,
      ledgerEntries: {
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          bucket: true,
          amount: true,
          reason: true,
          referenceId: true,
          createdAt: true,
        },
      },
      unlocks: {
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          creditCost: true,
          purchasedCredits: true,
          promotionalCredits: true,
          status: true,
          createdAt: true,
          lead: {
            select: { id: true, title: true, category: true, status: true },
          },
        },
      },
    },
  });
  const purchases = await prisma.leadCreditPurchase.findMany({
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
    purchasedBalance: wallet?.purchasedBalance ?? 0,
    promotionalBalance: wallet?.promotionalBalance ?? 0,
    ledgerEntries: wallet?.ledgerEntries ?? [],
    unlocks: wallet?.unlocks ?? [],
    purchases,
  };
}

export function isLeadCreditWalletError(
  error: unknown,
): error is LeadCreditWalletError {
  return error instanceof LeadCreditWalletError;
}
