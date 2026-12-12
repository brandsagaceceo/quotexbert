import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  isAiPrepaidCreditsEnabled,
  isContractorAiCreditSpendingEnabled,
  isUniversalCreditPurchasesEnabled,
  isUniversalAiCreditFallbackEnabled,
} from "@/lib/credit-flags";
import { PROPOSED_UNIVERSAL_CREDIT_PACKAGES } from "@/lib/proposed-contractor-plans";
import {
  getContractorAiLifetimeSpentCredits,
  getAiCreditMeterConfig,
  getContractorAiCreditSummary,
} from "@/lib/ai-credit-meter";
import { isContractorAutoPilotDatabaseReady } from "@/lib/contractor-autopilot/flags";
import { isUniversalAiCreditFallbackDatabaseReady } from "@/lib/credit-flags";
import { OPENAI_MODELS } from "@/lib/openai-client";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

function getMeteringMetadata(metadata: unknown): {
  status: string | null;
  operationType: string | null;
} {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return { status: null, operationType: null };
  }
  const record = metadata as Record<string, unknown>;
  return {
    status:
      typeof record.meteringStatus === "string" ? record.meteringStatus : null,
    operationType:
      typeof record.operationType === "string" ? record.operationType : null,
  };
}

export async function GET() {
  const authResult = await resolveAuthUser();
  if ("error" in authResult) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status },
    );
  }

  const contractor = await prisma.user.findUnique({
    where: { id: authResult.user.dbUserId },
    select: { role: true, isActive: true },
  });
  if (!contractor || contractor.role !== "contractor" || !contractor.isActive) {
    return NextResponse.json(
      { error: "An active contractor account is required" },
      { status: 403 },
    );
  }
  if (!isAiPrepaidCreditsEnabled()) {
    return NextResponse.json(
      { error: "Prepaid AI credits are not enabled in this environment." },
      { status: 503 },
    );
  }

  const wallet = await prisma.aiCreditWallet.findUnique({
    where: { contractorId: authResult.user.dbUserId },
    select: {
      id: true,
      balanceCredits: true,
      entries: {
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          kind: true,
          source: true,
          creditsDelta: true,
          usageId: true,
          provider: true,
          model: true,
          inputTokens: true,
          outputTokens: true,
          actualCostMicros: true,
          note: true,
          metadata: true,
          createdAt: true,
        },
      },
    },
  });
  const contractorAiSettings = isContractorAutoPilotDatabaseReady()
    ? await prisma.contractorAutoPilotSettings.findUnique({
        where: { contractorId: authResult.user.dbUserId },
        select: {
          dailyCreditLimit: true,
          monthlyCreditLimit: true,
          allowUniversalCreditFallback: true,
        },
      })
    : null;
  const allowUniversalFallback =
    isUniversalAiCreditFallbackEnabled() &&
    contractorAiSettings?.allowUniversalCreditFallback === true;
  const aiCreditPurchasesEnabled =
    isUniversalCreditPurchasesEnabled() &&
    isContractorAiCreditSpendingEnabled() &&
    allowUniversalFallback;
  const universalWallet = isUniversalAiCreditFallbackDatabaseReady()
    ? await prisma.universalCreditWallet.findUnique({
        where: { contractorId: authResult.user.dbUserId },
        select: { id: true, aiBalanceCredits: true },
      })
    : null;
  const [
    universalTransactions,
    lifetimeSpentCredits,
    autoPilotUsage,
    latestAllowanceGrant,
  ] = await Promise.all([
    universalWallet
      ? prisma.universalCreditTransaction.findMany({
          where: {
            walletId: universalWallet.id,
            purpose: "ai",
            kind: { in: ["purchase", "ai_usage", "refund", "adjustment"] },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            id: true,
            kind: true,
            source: true,
            purpose: true,
            creditsDelta: true,
            usageId: true,
            note: true,
            metadata: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
    getContractorAiLifetimeSpentCredits(authResult.user.dbUserId),
    isContractorAutoPilotDatabaseReady()
      ? Promise.all([
          prisma.contractorAutoPilotRun.count({
            where: {
              contractorId: authResult.user.dbUserId,
              status: "replied",
            },
          }),
          prisma.contractorAutoPilotRun.count({
            where: {
              contractorId: authResult.user.dbUserId,
              status: "drafted",
            },
          }),
          prisma.contractorAutoPilotRun.count({
            where: {
              contractorId: authResult.user.dbUserId,
              status: "replied",
              qualificationQuestionsCount: { gt: 0 },
            },
          }),
          prisma.contractorAutoPilotRun.count({
            where: {
              contractorId: authResult.user.dbUserId,
              quoteId: { not: null },
            },
          }),
        ]).then(
          ([
            responses,
            draftsPrepared,
            qualificationConversations,
            estimatesPrepared,
          ]) => ({
            responses,
            draftsPrepared,
            qualificationConversations,
            estimatesPrepared,
          }),
        )
      : Promise.resolve(null),
    wallet
      ? prisma.aiCreditTransaction.findFirst({
          where: {
            walletId: wallet.id,
            kind: "purchase",
            source: { in: ["subscription", "trial"] },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { metadata: true },
        })
      : Promise.resolve(null),
  ]);
  const configuredMeter = isContractorAiCreditSpendingEnabled()
    ? getAiCreditMeterConfig(OPENAI_MODELS.homeownerAssistant)
    : null;
  const meterConfig = configuredMeter
    ? {
        ...configuredMeter,
        dailyCreditLimit: Math.min(
          configuredMeter.dailyCreditLimit,
          contractorAiSettings?.dailyCreditLimit ??
            configuredMeter.dailyCreditLimit,
        ),
        monthlyCreditLimit: Math.min(
          configuredMeter.monthlyCreditLimit,
          contractorAiSettings?.monthlyCreditLimit ??
            configuredMeter.monthlyCreditLimit,
        ),
      }
    : null;
  const meterSummary = meterConfig
    ? await getContractorAiCreditSummary(authResult.user.dbUserId, meterConfig)
    : null;

  const aiTransactions =
    wallet?.entries.map((entry) => {
      const metering = getMeteringMetadata(entry.metadata);
      return {
        id: entry.id,
        kind: entry.kind,
        source: entry.source,
        creditsDelta: entry.creditsDelta,
        usageId: entry.usageId,
        provider: entry.provider,
        model: entry.model,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        actualCostMicros: entry.actualCostMicros?.toString() ?? null,
        note: entry.note,
        status: metering.status,
        operationType: metering.operationType,
        createdAt: entry.createdAt,
      };
    }) ?? [];
  const purchasedAiTransactions = universalTransactions.map((entry) => {
    const metering = getMeteringMetadata(entry.metadata);
    return {
      id: entry.id,
      kind: entry.kind,
      source: entry.source,
      purpose: entry.purpose,
      creditsDelta: entry.creditsDelta,
      usageId: entry.usageId,
      provider: null,
      model: null,
      inputTokens: null,
      outputTokens: null,
      actualCostMicros: null,
      note: entry.note,
      status: metering.status,
      operationType: metering.operationType,
      createdAt: entry.createdAt,
    };
  });
  const transactions = [...aiTransactions, ...purchasedAiTransactions]
    .sort(
      (left, right) =>
        new Date(right.createdAt).getTime() -
        new Date(left.createdAt).getTime(),
    )
    .slice(0, 50)
    .map((entry) => ({
      ...entry,
      createdAt: entry.createdAt.toISOString(),
    }));
  const allowanceMetadata =
    latestAllowanceGrant?.metadata &&
    typeof latestAllowanceGrant.metadata === "object"
      ? (latestAllowanceGrant.metadata as Record<string, unknown>)
      : null;
  const allowancePeriodEnd =
    allowanceMetadata && typeof allowanceMetadata.periodEnd === "string"
      ? new Date(allowanceMetadata.periodEnd)
      : null;
  const nextAllowanceRefresh =
    allowancePeriodEnd &&
    Number.isFinite(allowancePeriodEnd.getTime()) &&
    allowancePeriodEnd.getTime() > Date.now()
      ? allowancePeriodEnd
      : null;

  return NextResponse.json({
    balanceCredits: wallet?.balanceCredits ?? 0,
    spendableBalanceCredits:
      (wallet?.balanceCredits ?? 0) +
      (allowUniversalFallback ? (universalWallet?.aiBalanceCredits ?? 0) : 0),
    universalAiBalanceCredits: allowUniversalFallback
      ? (universalWallet?.aiBalanceCredits ?? 0)
      : 0,
    purchasedAiBalanceCredits: universalWallet?.aiBalanceCredits ?? 0,
    universalAiFallbackEnabled: allowUniversalFallback,
    lifetimeSpentCredits,
    nextAllowanceRefreshAt: nextAllowanceRefresh?.toISOString() ?? null,
    autoPilotUsage,
    creditPurchase: {
      enabled: aiCreditPurchasesEnabled,
      packages: aiCreditPurchasesEnabled
        ? PROPOSED_UNIVERSAL_CREDIT_PACKAGES
        : [],
    },
    ...(meterSummary
      ? {
          ...meterSummary,
          lowBalanceThresholdCredits: meterSummary.lowBalanceThreshold,
        }
      : {}),
    transactions,
  });
}
