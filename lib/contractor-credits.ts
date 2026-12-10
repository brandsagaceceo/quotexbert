import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasClaimableCategoryEntitlement } from "@/lib/subscription-access";
import {
  isLeadCreditRefundsEnabled,
  isAiPrepaidCreditsEnabled,
  isLeadCreditsEnabled,
  isSubscriptionCreditGrantsEnabled,
  isUniversalCreditsEnabled,
} from "@/lib/credit-flags";
import {
  getUniversalCreditBalanceUpdate,
  getUniversalCreditRefundPurpose,
  validateUniversalCreditPurchaseAllocation,
  type UniversalCreditPurpose,
} from "@/lib/universal-credit-allocation";
import { isAutomaticTrialBusinessVerificationAvailable } from "@/lib/proposed-contractor-plans";

type LeadCreditKind = "purchase" | "lead_unlock" | "refund" | "adjustment";
type AiCreditKind = "purchase" | "usage" | "refund" | "adjustment";
type UniversalCreditKind =
  | "purchase"
  | "lead_unlock"
  | "ai_usage"
  | "refund"
  | "adjustment";
export type CreditLedgerSource =
  | "legacy"
  | "subscription"
  | "trial"
  | "administrative";

interface CreditEntryBase {
  contractorId: string;
  kind: LeadCreditKind | AiCreditKind;
  source?: CreditLedgerSource;
  creditsDelta: number;
  idempotencyKey: string;
  note?: string;
  metadata?: Prisma.InputJsonValue;
}

interface LeadCreditEntryInput extends CreditEntryBase {
  kind: LeadCreditKind;
  leadId?: string;
  refundOfTransactionId?: string;
}

interface AiCreditEntryInput extends CreditEntryBase {
  kind: AiCreditKind;
  usageId?: string;
  provider?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  actualCostMicros?: bigint;
}

interface UniversalCreditEntryInput {
  contractorId: string;
  kind: UniversalCreditKind;
  creditsDelta: number;
  idempotencyKey: string;
  purpose?: UniversalCreditPurpose;
  purchaseId?: string;
  leadId?: string;
  usageId?: string;
  refundOfTransactionId?: string;
  note?: string;
  metadata?: Prisma.InputJsonValue;
}

export type CreditEntryResult =
  | { status: "applied"; balanceCredits: number }
  | { status: "included"; balanceCredits: number }
  | {
      status: "already_applied" | "already_unlocked" | "already_refunded";
      balanceCredits: number;
    }
  | { status: "insufficient_balance"; balanceCredits: number };

function validateCreditEntry(input: CreditEntryBase): void {
  if (!input.contractorId.trim()) throw new Error("CONTRACTOR_ID_REQUIRED");
  if (
    input.source !== undefined &&
    !["legacy", "subscription", "trial", "administrative"].includes(
      input.source,
    )
  ) {
    throw new Error("CREDIT_SOURCE_INVALID");
  }
  if (
    !Number.isSafeInteger(input.creditsDelta) ||
    input.creditsDelta === 0 ||
    Math.abs(input.creditsDelta) > 2_147_483_647
  ) {
    throw new Error("CREDIT_DELTA_INVALID");
  }
  if (!input.idempotencyKey.trim()) throw new Error("IDEMPOTENCY_KEY_REQUIRED");
}

export async function postLeadCreditEntry(
  input: LeadCreditEntryInput,
  transaction?: Prisma.TransactionClient,
): Promise<CreditEntryResult> {
  if (
    !isLeadCreditsEnabled() &&
    !(input.kind === "refund" && isLeadCreditRefundsEnabled())
  ) {
    throw new Error("LEAD_CREDITS_DISABLED");
  }
  validateCreditEntry(input);
  let ledgerSource: string = input.source ?? "legacy";
  if (input.kind === "lead_unlock") {
    if (!input.leadId || input.creditsDelta >= 0) {
      throw new Error("LEAD_UNLOCK_ENTRY_INVALID");
    }
    const leadId = input.leadId;
    const [contractor, lead] = await Promise.all([
      prisma.user.findUnique({
        where: { id: input.contractorId },
        select: { role: true, isActive: true },
      }),
      prisma.lead.findUnique({
        where: { id: leadId },
        select: {
          category: true,
          homeownerId: true,
          published: true,
          status: true,
          isSeeded: true,
        },
      }),
    ]);
    if (
      !contractor ||
      contractor.role !== "contractor" ||
      !contractor.isActive
    ) {
      throw new Error("ACTIVE_CONTRACTOR_REQUIRED");
    }
    if (
      !lead ||
      !lead.published ||
      lead.isSeeded ||
      lead.homeownerId === input.contractorId ||
      !["open", "claimed", "reviewing"].includes(lead.status)
    ) {
      throw new Error("LEAD_NOT_ELIGIBLE_FOR_UNLOCK");
    }
  }
  if (input.kind === "refund" && (!input.leadId || input.creditsDelta <= 0)) {
    throw new Error("LEAD_REFUND_ENTRY_INVALID");
  }
  if (input.kind !== "refund" && input.refundOfTransactionId !== undefined) {
    throw new Error("LEAD_REFUND_REFERENCE_INVALID");
  }
  if (input.kind === "purchase" && input.creditsDelta <= 0) {
    throw new Error("LEAD_PURCHASE_ENTRY_INVALID");
  }

  const applyEntry = async (
    tx: Prisma.TransactionClient,
  ): Promise<CreditEntryResult> => {
    const wallet = await tx.leadCreditWallet.upsert({
      where: { contractorId: input.contractorId },
      create: { contractorId: input.contractorId },
      update: {},
    });

    const existing = await tx.leadCreditTransaction.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      if (
        existing.walletId !== wallet.id ||
        existing.kind !== input.kind ||
        existing.creditsDelta !== input.creditsDelta ||
        existing.leadId !== (input.leadId ?? null) ||
        (input.refundOfTransactionId !== undefined &&
          existing.refundOfTransactionId !== input.refundOfTransactionId) ||
        (input.kind !== "refund" && existing.source !== ledgerSource) ||
        (input.kind === "refund" &&
          input.source !== undefined &&
          existing.source !== input.source)
      ) {
        throw new Error("IDEMPOTENCY_KEY_REUSED");
      }
      return {
        status:
          input.kind === "refund"
            ? "already_refunded"
            : input.kind === "lead_unlock"
              ? "already_unlocked"
              : "already_applied",
        balanceCredits: wallet.balanceCredits,
      };
    }
    if (input.kind === "lead_unlock" && input.leadId) {
      const [contractor, lead] = await Promise.all([
        tx.user.findUnique({
          where: { id: input.contractorId },
          select: { role: true, isActive: true },
        }),
        tx.lead.findUnique({
          where: { id: input.leadId },
          select: {
            category: true,
            homeownerId: true,
            published: true,
            status: true,
            isSeeded: true,
          },
        }),
      ]);
      if (
        !contractor ||
        contractor.role !== "contractor" ||
        !contractor.isActive
      ) {
        throw new Error("ACTIVE_CONTRACTOR_REQUIRED");
      }
      if (
        !lead ||
        !lead.published ||
        lead.isSeeded ||
        lead.homeownerId === input.contractorId ||
        !["open", "claimed", "reviewing"].includes(lead.status)
      ) {
        throw new Error("LEAD_NOT_ELIGIBLE_FOR_UNLOCK");
      }

      const subscriptions = await tx.contractorSubscription.findMany({
        where: { contractorId: input.contractorId },
        select: {
          category: true,
          status: true,
          canClaimLeads: true,
          currentPeriodEnd: true,
        },
      });
      if (hasClaimableCategoryEntitlement(subscriptions, lead.category)) {
        return {
          status: "included",
          balanceCredits: wallet.balanceCredits,
        };
      }
    }

    let refundOfTransactionId: string | undefined;
    if (input.kind === "lead_unlock" && input.leadId) {
      const existingUnlocks = await tx.leadCreditTransaction.findMany({
        where: {
          walletId: wallet.id,
          leadId: input.leadId,
          kind: "lead_unlock",
        },
        select: { id: true },
      });
      if (existingUnlocks.length) {
        const existingRefunds = await tx.leadCreditTransaction.findMany({
          where: {
            walletId: wallet.id,
            refundOfTransactionId: {
              in: existingUnlocks.map((entry) => entry.id),
            },
          },
          select: { refundOfTransactionId: true },
        });
        const refundedIds = new Set(
          existingRefunds.flatMap((entry) =>
            entry.refundOfTransactionId ? [entry.refundOfTransactionId] : [],
          ),
        );
        if (existingUnlocks.some((entry) => !refundedIds.has(entry.id))) {
          return {
            status: "already_unlocked",
            balanceCredits: wallet.balanceCredits,
          };
        }
      }
    }
    if (input.kind === "refund" && input.leadId) {
      const existingUnlocks = await tx.leadCreditTransaction.findMany({
        where: {
          walletId: wallet.id,
          leadId: input.leadId,
          kind: "lead_unlock",
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, creditsDelta: true, source: true },
      });
      if (!existingUnlocks.length) {
        throw new Error("LEAD_REFUND_WITHOUT_UNLOCK");
      }
      const existingRefunds = await tx.leadCreditTransaction.findMany({
        where: {
          walletId: wallet.id,
          refundOfTransactionId: {
            in: existingUnlocks.map((entry) => entry.id),
          },
        },
        select: { refundOfTransactionId: true },
      });
      const refundedIds = new Set(
        existingRefunds.flatMap((entry) =>
          entry.refundOfTransactionId ? [entry.refundOfTransactionId] : [],
        ),
      );
      const originalUnlock = input.refundOfTransactionId
        ? existingUnlocks.find(
            (entry) => entry.id === input.refundOfTransactionId,
          )
        : existingUnlocks.find((entry) => !refundedIds.has(entry.id));
      if (!originalUnlock) {
        if (input.refundOfTransactionId) {
          throw new Error("LEAD_REFUND_TRANSACTION_MISMATCH");
        }
        return {
          status: "already_refunded",
          balanceCredits: wallet.balanceCredits,
        };
      }
      if (refundedIds.has(originalUnlock.id)) {
        return {
          status: "already_refunded",
          balanceCredits: wallet.balanceCredits,
        };
      }
      if (input.creditsDelta !== -originalUnlock.creditsDelta) {
        throw new Error("LEAD_REFUND_AMOUNT_MISMATCH");
      }
      if (
        input.source !== undefined &&
        input.source !== originalUnlock.source
      ) {
        throw new Error("LEAD_REFUND_SOURCE_MISMATCH");
      }
      refundOfTransactionId = originalUnlock.id;
      ledgerSource = originalUnlock.source;
    }

    if (
      input.source !== undefined &&
      (input.kind === "lead_unlock" ||
        (input.kind === "adjustment" && input.creditsDelta < 0))
    ) {
      const sourceBalance = await tx.leadCreditTransaction.aggregate({
        where: { walletId: wallet.id, source: ledgerSource },
        _sum: { creditsDelta: true },
      });
      if ((sourceBalance._sum.creditsDelta ?? 0) < -input.creditsDelta) {
        return {
          status: "insufficient_balance",
          balanceCredits: wallet.balanceCredits,
        };
      }
    }

    const update = await tx.leadCreditWallet.updateMany({
      where: {
        id: wallet.id,
        ...(input.creditsDelta < 0
          ? { balanceCredits: { gte: -input.creditsDelta } }
          : {}),
      },
      data: {
        balanceCredits: { increment: input.creditsDelta },
        updatedAt: new Date(),
      },
    });
    if (update.count !== 1) {
      return {
        status: "insufficient_balance",
        balanceCredits: wallet.balanceCredits,
      };
    }

    await tx.leadCreditTransaction.create({
      data: {
        walletId: wallet.id,
        kind: input.kind,
        source: ledgerSource,
        creditsDelta: input.creditsDelta,
        idempotencyKey: input.idempotencyKey,
        ...(input.leadId !== undefined ? { leadId: input.leadId } : {}),
        ...(refundOfTransactionId !== undefined
          ? { refundOfTransactionId }
          : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      },
    });
    const updatedWallet = await tx.leadCreditWallet.findUniqueOrThrow({
      where: { id: wallet.id },
      select: { balanceCredits: true },
    });
    return {
      status: "applied",
      balanceCredits: updatedWallet.balanceCredits,
    };
  };

  return transaction
    ? applyEntry(transaction)
    : prisma.$transaction(applyEntry, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
}

export async function postAiCreditEntry(
  input: AiCreditEntryInput,
  transaction?: Prisma.TransactionClient,
): Promise<CreditEntryResult> {
  if (!isAiPrepaidCreditsEnabled())
    throw new Error("AI_PREPAID_CREDITS_DISABLED");
  validateCreditEntry(input);
  let ledgerSource: string = input.source ?? "legacy";
  if (input.kind === "usage" && (!input.usageId || input.creditsDelta >= 0)) {
    throw new Error("AI_USAGE_ENTRY_INVALID");
  }
  if (input.kind === "refund" && (!input.usageId || input.creditsDelta <= 0)) {
    throw new Error("AI_REFUND_ENTRY_INVALID");
  }
  if (input.kind === "purchase" && input.creditsDelta <= 0) {
    throw new Error("AI_PURCHASE_ENTRY_INVALID");
  }
  for (const tokenCount of [input.inputTokens, input.outputTokens]) {
    if (
      tokenCount !== undefined &&
      (!Number.isSafeInteger(tokenCount) ||
        tokenCount < 0 ||
        tokenCount > 2_147_483_647)
    ) {
      throw new Error("AI_TOKEN_COUNT_INVALID");
    }
  }
  if (
    input.actualCostMicros !== undefined &&
    input.actualCostMicros.toString().startsWith("-")
  ) {
    throw new Error("AI_ACTUAL_COST_INVALID");
  }

  const applyEntry = async (
    tx: Prisma.TransactionClient,
  ): Promise<CreditEntryResult> => {
      const wallet = await tx.aiCreditWallet.upsert({
        where: { contractorId: input.contractorId },
        create: { contractorId: input.contractorId },
        update: {},
      });

      const existing = await tx.aiCreditTransaction.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (existing) {
        if (
          existing.walletId !== wallet.id ||
          existing.kind !== input.kind ||
          existing.creditsDelta !== input.creditsDelta ||
          existing.usageId !== (input.usageId ?? null) ||
          (input.kind !== "refund" && existing.source !== ledgerSource) ||
          (input.kind === "refund" &&
            input.source !== undefined &&
            existing.source !== input.source)
        ) {
          throw new Error("IDEMPOTENCY_KEY_REUSED");
        }
        return {
          status:
            input.kind === "refund" ? "already_refunded" : "already_applied",
          balanceCredits: wallet.balanceCredits,
        };
      }

      if (
        (input.kind === "usage" || input.kind === "refund") &&
        input.usageId
      ) {
        const existingUsageEntry = await tx.aiCreditTransaction.findUnique({
          where: {
            walletId_usageId_kind: {
              walletId: wallet.id,
              usageId: input.usageId,
              kind: "usage",
            },
          },
        });
        if (input.kind === "refund" && !existingUsageEntry) {
          throw new Error("AI_REFUND_WITHOUT_USAGE");
        }
        if (input.kind === "refund" && existingUsageEntry) {
          if (
            input.source !== undefined &&
            input.source !== existingUsageEntry.source
          ) {
            throw new Error("AI_REFUND_SOURCE_MISMATCH");
          }
          ledgerSource = existingUsageEntry.source;
        }
        if (
          input.kind === "refund" &&
          existingUsageEntry &&
          input.creditsDelta !== -existingUsageEntry.creditsDelta
        ) {
          throw new Error("AI_REFUND_AMOUNT_MISMATCH");
        }
        if (existingUsageEntry) {
          if (input.kind === "usage") {
            if (
              existingUsageEntry.creditsDelta !== input.creditsDelta ||
              (input.source !== undefined &&
                existingUsageEntry.source !== input.source)
            ) {
              throw new Error("AI_USAGE_ID_REUSED");
            }
            return {
              status: "already_applied",
              balanceCredits: wallet.balanceCredits,
            };
          }
          const existingRefund = await tx.aiCreditTransaction.findUnique({
            where: {
              walletId_usageId_kind: {
                walletId: wallet.id,
                usageId: input.usageId,
                kind: "refund",
              },
            },
          });
          if (existingRefund) {
            return {
              status: "already_refunded",
              balanceCredits: wallet.balanceCredits,
            };
          }
        }
      }

      if (
        input.creditsDelta < 0 &&
        (input.kind === "usage" || input.kind === "adjustment")
      ) {
        const sourceBalance = await tx.aiCreditTransaction.aggregate({
          where: { walletId: wallet.id, source: ledgerSource },
          _sum: { creditsDelta: true },
        });
        if ((sourceBalance._sum.creditsDelta ?? 0) < -input.creditsDelta) {
          return {
            status: "insufficient_balance",
            balanceCredits: wallet.balanceCredits,
          };
        }
      }

      const update = await tx.aiCreditWallet.updateMany({
        where: {
          id: wallet.id,
          ...(input.creditsDelta < 0
            ? { balanceCredits: { gte: -input.creditsDelta } }
            : {}),
        },
        data: {
          balanceCredits: { increment: input.creditsDelta },
          updatedAt: new Date(),
        },
      });
      if (update.count !== 1) {
        return {
          status: "insufficient_balance",
          balanceCredits: wallet.balanceCredits,
        };
      }

      await tx.aiCreditTransaction.create({
        data: {
          walletId: wallet.id,
          kind: input.kind,
          source: ledgerSource,
          creditsDelta: input.creditsDelta,
          idempotencyKey: input.idempotencyKey,
          ...(input.usageId !== undefined ? { usageId: input.usageId } : {}),
          ...(input.provider !== undefined ? { provider: input.provider } : {}),
          ...(input.model !== undefined ? { model: input.model } : {}),
          ...(input.inputTokens !== undefined
            ? { inputTokens: input.inputTokens }
            : {}),
          ...(input.outputTokens !== undefined
            ? { outputTokens: input.outputTokens }
            : {}),
          ...(input.actualCostMicros !== undefined
            ? { actualCostMicros: input.actualCostMicros }
            : {}),
          ...(input.note !== undefined ? { note: input.note } : {}),
          ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
        },
      });
      const updatedWallet = await tx.aiCreditWallet.findUniqueOrThrow({
        where: { id: wallet.id },
        select: { balanceCredits: true },
      });
      return {
        status: "applied",
        balanceCredits: updatedWallet.balanceCredits,
      };
  };

  return transaction
    ? applyEntry(transaction)
    : prisma.$transaction(applyEntry, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
}

export async function grantContractorCreditAllowance(
  input: {
    contractorId: string;
    planId: string;
    grantId: string;
    source: "subscription" | "trial";
    leadCredits: number;
    aiCredits: number;
    periodEnd?: Date | null;
  },
  transaction?: Prisma.TransactionClient,
): Promise<{ lead: CreditEntryResult; ai: CreditEntryResult }> {
  if (!isSubscriptionCreditGrantsEnabled()) {
    throw new Error("SUBSCRIPTION_CREDIT_GRANTS_DISABLED");
  }
  if (
    input.source === "trial" &&
    !isAutomaticTrialBusinessVerificationAvailable()
  ) {
    throw new Error("TRIAL_BUSINESS_ELIGIBILITY_REVIEW_REQUIRED");
  }
  if (!input.grantId.trim() || !input.planId.trim()) {
    throw new Error("SUBSCRIPTION_CREDIT_GRANT_REFERENCE_REQUIRED");
  }
  for (const amount of [input.leadCredits, input.aiCredits]) {
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error("SUBSCRIPTION_CREDIT_GRANT_AMOUNT_INVALID");
    }
  }

  const applyGrant = async (
    tx: Prisma.TransactionClient,
  ): Promise<{ lead: CreditEntryResult; ai: CreditEntryResult }> => {
    const lead = await postLeadCreditEntry(
      {
        contractorId: input.contractorId,
        kind: "purchase",
        source: input.source,
        creditsDelta: input.leadCredits,
        idempotencyKey: `${input.grantId}:lead`,
        note: `Lead allowance for ${input.planId}`,
        metadata: { grantId: input.grantId, planId: input.planId },
      },
      tx,
    );
    const ai = await postAiCreditEntry(
      {
        contractorId: input.contractorId,
        kind: "purchase",
        source: input.source,
        creditsDelta: input.aiCredits,
        idempotencyKey: `${input.grantId}:ai`,
        note: `AI allowance for ${input.planId}`,
        metadata: { grantId: input.grantId, planId: input.planId },
      },
      tx,
    );
    if (ai.status === "applied") {
      const wallet = await tx.aiCreditWallet.findUnique({
        where: { contractorId: input.contractorId },
        select: { id: true },
      });
      if (!wallet) throw new Error("AI_CREDIT_WALLET_NOT_FOUND");
      const sourceBalances = await tx.aiCreditTransaction.groupBy({
        by: ["source"],
        where: {
          walletId: wallet.id,
          source: { in: ["subscription", "trial"] },
        },
        _sum: { creditsDelta: true },
      });
      const allowanceBaselineCredits = sourceBalances.reduce(
        (total, entry) => total + (entry._sum.creditsDelta ?? 0),
        0,
      );
      if (
        !Number.isSafeInteger(allowanceBaselineCredits) ||
        allowanceBaselineCredits < input.aiCredits
      ) {
        throw new Error("AI_CREDIT_ALLOWANCE_BASELINE_INVALID");
      }
      await tx.aiCreditTransaction.update({
        where: { idempotencyKey: `${input.grantId}:ai` },
        data: {
          metadata: {
            grantId: input.grantId,
            planId: input.planId,
            allowancePeriodId: input.grantId,
            allowanceBaselineCredits,
            periodEnd: input.periodEnd?.toISOString() ?? null,
          },
        },
      });
    }
    if (lead.status === "insufficient_balance" || ai.status === "insufficient_balance") {
      throw new Error("SUBSCRIPTION_CREDIT_GRANT_FAILED");
    }
    return { lead, ai };
  };

  return transaction
    ? applyGrant(transaction)
    : prisma.$transaction(applyGrant, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
}

export async function grantPaidSubscriptionCredits(input: {
  contractorId: string;
  planId: string;
  invoiceId: string;
  leadCredits: number;
  aiCredits: number;
  periodEnd: Date | null;
}): Promise<{ lead: CreditEntryResult; ai: CreditEntryResult }> {
  return grantContractorCreditAllowance({
    contractorId: input.contractorId,
    planId: input.planId,
    grantId: `subscription-invoice:${input.invoiceId}`,
    source: "subscription",
    leadCredits: input.leadCredits,
    aiCredits: input.aiCredits,
    periodEnd: input.periodEnd,
  });
}

export async function postUniversalCreditEntry(
  input: UniversalCreditEntryInput,
  transaction?: Prisma.TransactionClient,
): Promise<CreditEntryResult> {
  if (!isUniversalCreditsEnabled())
    throw new Error("UNIVERSAL_CREDITS_DISABLED");
  if (!input.contractorId.trim()) throw new Error("CONTRACTOR_ID_REQUIRED");
  if (
    !Number.isSafeInteger(input.creditsDelta) ||
    input.creditsDelta === 0 ||
    Math.abs(input.creditsDelta) > 2_147_483_647
  ) {
    throw new Error("CREDIT_DELTA_INVALID");
  }
  if (!input.idempotencyKey.trim()) throw new Error("IDEMPOTENCY_KEY_REQUIRED");

  if (
    input.kind === "purchase" &&
    (input.creditsDelta <= 0 ||
      !input.purpose ||
      !input.purchaseId?.trim() ||
      input.leadId !== undefined ||
      input.usageId !== undefined ||
      input.refundOfTransactionId !== undefined)
  ) {
    throw new Error("UNIVERSAL_PURCHASE_ENTRY_INVALID");
  }
  if (
    input.kind === "lead_unlock" &&
    (!input.leadId ||
      input.creditsDelta >= 0 ||
      input.usageId !== undefined ||
      input.refundOfTransactionId !== undefined ||
      input.purchaseId !== undefined ||
      (input.purpose !== undefined && input.purpose !== "lead"))
  ) {
    throw new Error("UNIVERSAL_LEAD_UNLOCK_ENTRY_INVALID");
  }
  if (
    input.kind === "ai_usage" &&
    (!input.usageId ||
      input.creditsDelta >= 0 ||
      input.leadId !== undefined ||
      input.refundOfTransactionId !== undefined ||
      input.purchaseId !== undefined ||
      (input.purpose !== undefined && input.purpose !== "ai"))
  ) {
    throw new Error("UNIVERSAL_AI_USAGE_ENTRY_INVALID");
  }
  if (
    input.kind === "refund" &&
    (input.creditsDelta <= 0 ||
      !input.refundOfTransactionId ||
      input.leadId !== undefined ||
      input.usageId !== undefined ||
      input.purchaseId !== undefined ||
      input.purpose !== undefined)
  ) {
    throw new Error("UNIVERSAL_REFUND_ENTRY_INVALID");
  }
  if (
    input.kind === "adjustment" &&
    (!input.usageId ||
      input.purpose !== "ai" ||
      input.leadId !== undefined ||
      input.purchaseId !== undefined ||
      input.refundOfTransactionId !== undefined)
  ) {
    throw new Error("UNIVERSAL_AI_ADJUSTMENT_ENTRY_INVALID");
  }

  const applyEntry = async (
    tx: Prisma.TransactionClient,
  ): Promise<CreditEntryResult> => {
      const contractor = await tx.user.findUnique({
        where: { id: input.contractorId },
        select: { role: true, isActive: true },
      });
      if (
        !contractor ||
        contractor.role !== "contractor" ||
        !contractor.isActive
      ) {
        throw new Error("ACTIVE_CONTRACTOR_REQUIRED");
      }

      const wallet = await tx.universalCreditWallet.upsert({
        where: { contractorId: input.contractorId },
        create: { contractorId: input.contractorId },
        update: {},
      });
      let ledgerPurpose: UniversalCreditPurpose | null =
        input.kind === "purchase"
          ? input.purpose ?? null
          : input.kind === "lead_unlock"
            ? "lead"
            : input.kind === "ai_usage"
              ? "ai"
              : input.kind === "adjustment"
                ? input.purpose ?? null
                : null;
      const existing = await tx.universalCreditTransaction.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (existing) {
        if (
          existing.walletId !== wallet.id ||
          existing.kind !== input.kind ||
          existing.creditsDelta !== input.creditsDelta ||
          (input.kind !== "refund" &&
            (existing.purpose !== ledgerPurpose ||
              existing.leadId !== (input.leadId ?? null) ||
              existing.usageId !== (input.usageId ?? null))) ||
          existing.refundOfTransactionId !==
            (input.refundOfTransactionId ?? null) ||
          existing.purchaseId !== (input.purchaseId ?? null)
        ) {
          throw new Error("IDEMPOTENCY_KEY_REUSED");
        }
        return {
          status:
            input.kind === "refund"
              ? "already_refunded"
              : input.kind === "lead_unlock"
                ? "already_unlocked"
                : "already_applied",
          balanceCredits:
            wallet.leadBalanceCredits + wallet.aiBalanceCredits,
        };
      }
      if (input.kind === "purchase" && input.purchaseId) {
        const existingPurchase = await tx.universalCreditTransaction.findUnique(
          {
            where: { purchaseId: input.purchaseId },
            select: {
              walletId: true,
              kind: true,
              creditsDelta: true,
              purpose: true,
            },
          },
        );
        if (existingPurchase) {
          if (
            existingPurchase.walletId !== wallet.id ||
            existingPurchase.kind !== "purchase" ||
            existingPurchase.creditsDelta !== input.creditsDelta ||
            existingPurchase.purpose !== ledgerPurpose
          ) {
            throw new Error("UNIVERSAL_PURCHASE_ID_REUSED");
          }
          return {
            status: "already_applied",
            balanceCredits:
              wallet.leadBalanceCredits + wallet.aiBalanceCredits,
          };
        }
      }

      if (input.kind === "lead_unlock" && input.leadId) {
        const lead = await tx.lead.findUnique({
          where: { id: input.leadId },
          select: {
            category: true,
            homeownerId: true,
            published: true,
            status: true,
            isSeeded: true,
          },
        });
        if (
          !lead ||
          !lead.published ||
          lead.isSeeded ||
          lead.homeownerId === input.contractorId ||
          !["open", "claimed", "reviewing"].includes(lead.status)
        ) {
          throw new Error("LEAD_NOT_ELIGIBLE_FOR_UNLOCK");
        }

        const subscriptions = await tx.contractorSubscription.findMany({
          where: { contractorId: input.contractorId },
          select: {
            category: true,
            status: true,
            canClaimLeads: true,
            currentPeriodEnd: true,
          },
        });
        if (hasClaimableCategoryEntitlement(subscriptions, lead.category)) {
          return {
            status: "included",
            balanceCredits:
              wallet.leadBalanceCredits + wallet.aiBalanceCredits,
          };
        }

        const unlocks = await tx.universalCreditTransaction.findMany({
          where: {
            walletId: wallet.id,
            leadId: input.leadId,
            kind: "lead_unlock",
          },
          select: { id: true },
        });
        if (unlocks.length) {
          const refunds = await tx.universalCreditTransaction.findMany({
            where: {
              walletId: wallet.id,
              refundOfTransactionId: { in: unlocks.map((entry) => entry.id) },
            },
            select: { refundOfTransactionId: true },
          });
          const refundedIds = new Set(
            refunds.flatMap((entry) =>
              entry.refundOfTransactionId ? [entry.refundOfTransactionId] : [],
            ),
          );
          if (unlocks.some((entry) => !refundedIds.has(entry.id))) {
            return {
              status: "already_unlocked",
              balanceCredits:
                wallet.leadBalanceCredits + wallet.aiBalanceCredits,
            };
          }
        }
      }

      let refundOfTransaction:
        | {
            id: string;
            walletId: string;
            kind: string;
            creditsDelta: number;
            purpose: string;
            leadId: string | null;
            usageId: string | null;
            source: string;
          }
        | undefined;
      if (input.kind === "refund" && input.refundOfTransactionId) {
        refundOfTransaction =
          (await tx.universalCreditTransaction.findUnique({
            where: { id: input.refundOfTransactionId },
            select: {
              id: true,
              walletId: true,
              kind: true,
              creditsDelta: true,
              purpose: true,
              leadId: true,
              usageId: true,
              source: true,
            },
          })) ?? undefined;
        if (
          !refundOfTransaction ||
          refundOfTransaction.walletId !== wallet.id ||
          (refundOfTransaction.kind !== "lead_unlock" &&
            refundOfTransaction.kind !== "ai_usage") ||
          refundOfTransaction.creditsDelta >= 0
        ) {
          throw new Error("UNIVERSAL_REFUND_WITHOUT_USAGE");
        }
        if (input.creditsDelta !== -refundOfTransaction.creditsDelta) {
          throw new Error("UNIVERSAL_REFUND_AMOUNT_MISMATCH");
        }
        ledgerPurpose = getUniversalCreditRefundPurpose(
          refundOfTransaction.kind,
          refundOfTransaction.purpose,
        );
        const existingRefund = await tx.universalCreditTransaction.findUnique({
          where: { refundOfTransactionId: refundOfTransaction.id },
          select: { id: true },
        });
        if (existingRefund) {
          return {
            status: "already_refunded",
            balanceCredits:
              wallet.leadBalanceCredits + wallet.aiBalanceCredits,
          };
        }
      }

      if (input.kind === "ai_usage" && input.usageId) {
        const existingUsage = await tx.universalCreditTransaction.findUnique({
          where: {
            walletId_usageId_kind: {
              walletId: wallet.id,
              usageId: input.usageId,
              kind: "ai_usage",
            },
          },
        });
        if (existingUsage) {
          if (existingUsage.creditsDelta !== input.creditsDelta) {
            throw new Error("UNIVERSAL_AI_USAGE_ID_REUSED");
          }
          return {
            status: "already_applied",
            balanceCredits:
              wallet.leadBalanceCredits + wallet.aiBalanceCredits,
          };
        }
      }

      if (input.kind === "adjustment" && input.usageId) {
        const existingUsage = await tx.universalCreditTransaction.findUnique({
          where: {
            walletId_usageId_kind: {
              walletId: wallet.id,
              usageId: input.usageId,
              kind: "ai_usage",
            },
          },
        });
        if (!existingUsage || existingUsage.purpose !== "ai") {
          throw new Error("UNIVERSAL_AI_ADJUSTMENT_WITHOUT_USAGE");
        }
        const existingAdjustment =
          await tx.universalCreditTransaction.findUnique({
            where: {
              walletId_usageId_kind: {
                walletId: wallet.id,
                usageId: input.usageId,
                kind: "adjustment",
              },
            },
          });
        if (existingAdjustment) {
          if (
            existingAdjustment.creditsDelta !== input.creditsDelta ||
            existingAdjustment.purpose !== "ai"
          ) {
            throw new Error("UNIVERSAL_AI_ADJUSTMENT_ID_REUSED");
          }
          return {
            status: "already_applied",
            balanceCredits:
              wallet.leadBalanceCredits + wallet.aiBalanceCredits,
          };
        }
      }

      if (!ledgerPurpose) throw new Error("UNIVERSAL_CREDIT_PURPOSE_REQUIRED");
      const balanceUpdate = getUniversalCreditBalanceUpdate(
        ledgerPurpose,
        input.creditsDelta,
      );
      const update = await tx.universalCreditWallet.updateMany({
        where: {
          id: wallet.id,
          ...balanceUpdate.where,
        },
        data: {
          ...balanceUpdate.data,
          updatedAt: new Date(),
        },
      });
      if (update.count !== 1) {
        return {
          status: "insufficient_balance",
          balanceCredits:
            wallet.leadBalanceCredits + wallet.aiBalanceCredits,
        };
      }

      await tx.universalCreditTransaction.create({
        data: {
          walletId: wallet.id,
          kind: input.kind,
          source: refundOfTransaction?.source ?? "purchased",
          creditsDelta: input.creditsDelta,
          purpose: ledgerPurpose,
          ...(input.leadId !== undefined ? { leadId: input.leadId } : {}),
          ...(input.usageId !== undefined ? { usageId: input.usageId } : {}),
          ...(input.purchaseId !== undefined
            ? { purchaseId: input.purchaseId }
            : {}),
          ...(refundOfTransaction !== undefined
            ? {
                refundOfTransactionId: refundOfTransaction.id,
                purpose: refundOfTransaction.purpose,
                leadId: refundOfTransaction.leadId,
                usageId: refundOfTransaction.usageId,
              }
            : {}),
          idempotencyKey: input.idempotencyKey,
          ...(input.note !== undefined ? { note: input.note } : {}),
          ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
        },
      });
      const updatedWallet = await tx.universalCreditWallet.findUniqueOrThrow({
        where: { id: wallet.id },
        select: { leadBalanceCredits: true, aiBalanceCredits: true },
      });
      return {
        status: "applied",
        balanceCredits:
          updatedWallet.leadBalanceCredits + updatedWallet.aiBalanceCredits,
      };
  };

  return transaction
    ? applyEntry(transaction)
    : prisma.$transaction(applyEntry, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
}

export async function purchaseUniversalCreditBundle(input: {
  contractorId: string;
  purchaseId: string;
  totalCredits: number;
  leadCredits: number;
  aiCredits: number;
  note?: string;
  metadata?: Record<string, string | number | boolean>;
}): Promise<CreditEntryResult[]> {
  if (!isUniversalCreditsEnabled()) {
    throw new Error("UNIVERSAL_CREDITS_DISABLED");
  }
  if (!input.contractorId.trim() || !input.purchaseId.trim()) {
    throw new Error("UNIVERSAL_CREDIT_PURCHASE_REFERENCE_REQUIRED");
  }
  validateUniversalCreditPurchaseAllocation(
    input.totalCredits,
    input.leadCredits,
    input.aiCredits,
  );

  return prisma.$transaction(
    async (tx) => {
      const results: CreditEntryResult[] = [];
      for (const [purpose, credits] of [
        ["lead", input.leadCredits],
        ["ai", input.aiCredits],
      ] as const) {
        if (credits === 0) continue;
        results.push(
          await postUniversalCreditEntry(
            {
              contractorId: input.contractorId,
              kind: "purchase",
              purpose,
              creditsDelta: credits,
              purchaseId: `${input.purchaseId}:${purpose}`,
              idempotencyKey: `universal-purchase:${input.purchaseId}:${purpose}`,
              note:
                input.note ??
                `Purchased universal credits allocated to ${purpose}`,
              metadata: {
                purchaseId: input.purchaseId,
                totalCredits: input.totalCredits,
                leadCredits: input.leadCredits,
                aiCredits: input.aiCredits,
                ...input.metadata,
              },
            },
            tx,
          ),
        );
      }
      return results;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}
