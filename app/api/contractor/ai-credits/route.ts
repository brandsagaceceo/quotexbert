import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  isAiPrepaidCreditsEnabled,
  isContractorAiCreditSpendingEnabled,
  isUniversalAiCreditFallbackEnabled,
} from "@/lib/credit-flags";
import {
  getAiCreditMeterConfig,
  getContractorAiCreditSummary,
} from "@/lib/ai-credit-meter";
import { isContractorAutoPilotDatabaseReady } from "@/lib/contractor-autopilot/flags";
import { OPENAI_MODELS } from "@/lib/openai-client";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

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
          createdAt: true,
        },
      },
    },
  });
  const contractorAiSettings =
    isContractorAutoPilotDatabaseReady()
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
  const universalWallet =
    allowUniversalFallback
      ? await prisma.universalCreditWallet.findUnique({
          where: { contractorId: authResult.user.dbUserId },
          select: { aiBalanceCredits: true },
        })
      : null;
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
    ? await getContractorAiCreditSummary(
        authResult.user.dbUserId,
        meterConfig,
      )
    : null;

  return NextResponse.json({
    balanceCredits: wallet?.balanceCredits ?? 0,
    spendableBalanceCredits:
      (wallet?.balanceCredits ?? 0) +
      (universalWallet?.aiBalanceCredits ?? 0),
    universalAiBalanceCredits: universalWallet?.aiBalanceCredits ?? 0,
    ...(meterSummary
      ? {
          ...meterSummary,
          lowBalanceThresholdCredits: meterSummary.lowBalanceThreshold,
        }
      : {}),
    transactions:
      wallet?.entries.map((entry) => ({
        ...entry,
        actualCostMicros: entry.actualCostMicros?.toString() ?? null,
      })) ?? [],
  });
}
