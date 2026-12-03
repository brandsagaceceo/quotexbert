import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasClaimableCategoryEntitlement } from "@/lib/subscription-access";
import {
  allocateLeadCreditDebit,
  getLeadCreditCost,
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
  | "refund"
  | "adjustment";

interface GrantLeadCreditsInput {
  contractorId: string;
  bucket: LeadCreditBucket;
  amount: number;
  reason: CreditGrantReason;
  idempotencyKey: string;
  referenceId?: string;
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
    (input.reason === "promotional_grant" && input.bucket !== "promotional")
  ) {
    throw new LeadCreditWalletError(
      "Credit grant reason does not match its wallet bucket.",
      400,
    );
  }
  if (input.reason === "promotional_grant") {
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

export async function grantLeadCredits(input: GrantLeadCreditsInput) {
  validateGrant(input);

  try {
    return await prisma.$transaction(async (transaction) => {
      const contractor = await transaction.user.findUnique({
        where: { id: input.contractorId },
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
        },
      });

      return { applied: true, wallet: updatedWallet };
    });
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
) {
  if (!contractorId.trim() || !leadId.trim()) {
    throw new LeadCreditWalletError("A contractor and lead are required.", 400);
  }

  try {
    return await prisma.$transaction(async (transaction) => {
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
        select: { id: true, category: true, isVerified: true, status: true },
      });
      if (!lead) {
        throw new LeadCreditWalletError(
          "This lead is not available for credit unlock.",
          404,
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

      const cost = getLeadCreditCost(lead.category);
      if (cost === null) {
        throw new LeadCreditWalletError(
          "Lead credit pricing is not configured for this trade.",
          503,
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

    const wallet = await prisma.leadCreditWallet.findUnique({
      where: { contractorId },
      select: { id: true },
    });
    if (!wallet) throw error;
    const existing = await prisma.leadCreditUnlock.findUnique({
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

export function isLeadCreditWalletError(
  error: unknown,
): error is LeadCreditWalletError {
  return error instanceof LeadCreditWalletError;
}
