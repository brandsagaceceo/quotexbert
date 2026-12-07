import { Prisma } from "@prisma/client";
import {
  getCrossedAiCreditAlertThresholds,
  isAiCreditAlertThreshold,
  type AiCreditAlertThreshold,
} from "@/lib/ai-credit-alert-policy";
import { isSendableEmail, sendSharedEmail } from "@/lib/email";
import { isAiCreditBalanceAlertsEnabled } from "@/lib/credit-flags";
import { isContractorAutoPilotDatabaseReady } from "@/lib/contractor-autopilot/flags";
import { prisma } from "@/lib/prisma";

const INCLUDED_AI_SOURCES = ["subscription", "trial"] as const;

function metadataRecord(value: Prisma.JsonValue | null): Record<string, unknown> {
  if (!value || Array.isArray(value) || typeof value !== "object") return {};
  return value as Record<string, unknown>;
}

function alertCopy(threshold: AiCreditAlertThreshold) {
  if (threshold === 0) {
    return {
      title: "Included AI credits are exhausted",
      message:
        "Your included AI credits are exhausted. If no other authorized AI credits are available, paid AI operations may pause. Review your balance; no credit purchase happens automatically.",
    };
  }
  return {
    title: `Included AI credits at ${threshold}%`,
    message: `Your included AI credit balance has reached ${threshold}% or less. Review your balance and recent usage.`,
  };
}

export async function createAiCreditBalanceAlerts(
  transaction: Prisma.TransactionClient,
  contractorId: string,
): Promise<string[]> {
  if (
    !isAiCreditBalanceAlertsEnabled() ||
    !isContractorAutoPilotDatabaseReady()
  ) {
    return [];
  }

  const wallet = await transaction.aiCreditWallet.findUnique({
    where: { contractorId },
    select: { id: true },
  });
  if (!wallet) return [];

  const latestGrant = await transaction.aiCreditTransaction.findFirst({
    where: {
      walletId: wallet.id,
      source: { in: [...INCLUDED_AI_SOURCES] },
      kind: "purchase",
    },
    orderBy: { createdAt: "desc" },
    select: { metadata: true },
  });
  if (!latestGrant) return [];

  const grantMetadata = metadataRecord(latestGrant.metadata);
  const allowancePeriodId = grantMetadata.allowancePeriodId;
  const baselineCredits = grantMetadata.allowanceBaselineCredits;
  if (
    typeof allowancePeriodId !== "string" ||
    !allowancePeriodId ||
    typeof baselineCredits !== "number"
  ) {
    return [];
  }
  if (!Number.isSafeInteger(baselineCredits) || baselineCredits <= 0) {
    throw new Error("AI_CREDIT_ALERT_BASELINE_INVALID");
  }

  const [balances, settings, user] = await Promise.all([
    transaction.aiCreditTransaction.groupBy({
      by: ["source"],
      where: { walletId: wallet.id, source: { in: [...INCLUDED_AI_SOURCES] } },
      _sum: { creditsDelta: true },
    }),
    transaction.contractorAutoPilotSettings.findUnique({
      where: { contractorId },
      select: {
        notifyLowCreditAt25: true,
        notifyLowCreditAt10: true,
        notifyLowCreditAtZero: true,
        notifyLowCreditEmail: true,
      },
    }),
    transaction.user.findUnique({
      where: { id: contractorId },
      select: { notifyMessageInApp: true },
    }),
  ]);
  if (!user) throw new Error("AI_CREDIT_ALERT_CONTRACTOR_NOT_FOUND");

  const remainingCredits = balances.reduce(
    (total, entry) => total + (entry._sum.creditsDelta ?? 0),
    0,
  );
  if (!Number.isSafeInteger(remainingCredits) || remainingCredits < 0) {
    throw new Error("AI_CREDIT_ALERT_BALANCE_INVALID");
  }
  const enabledThresholds = new Set<AiCreditAlertThreshold>();
  if (settings?.notifyLowCreditAt25 !== false) enabledThresholds.add(25);
  if (settings?.notifyLowCreditAt10 !== false) enabledThresholds.add(10);
  if (settings?.notifyLowCreditAtZero !== false) enabledThresholds.add(0);

  const deliveries: Array<{
    id: string;
    thresholdPercent: AiCreditAlertThreshold;
  }> = [];
  for (const threshold of getCrossedAiCreditAlertThresholds(
    baselineCredits,
    remainingCredits,
  )) {
    if (!enabledThresholds.has(threshold)) continue;
    const created = await transaction.aiCreditAlertDelivery.createMany({
      data: [
        {
          contractorId,
          allowancePeriodId,
          thresholdPercent: threshold,
        },
      ],
      skipDuplicates: true,
    });
    if (created.count === 0) continue;

    const delivery = await transaction.aiCreditAlertDelivery.findUnique({
      where: {
        contractorId_allowancePeriodId_thresholdPercent: {
          contractorId,
          allowancePeriodId,
          thresholdPercent: threshold,
        },
      },
      select: { id: true },
    });
    if (!delivery) throw new Error("AI_CREDIT_ALERT_DELIVERY_NOT_FOUND");
    deliveries.push({ id: delivery.id, thresholdPercent: threshold });

    if (user.notifyMessageInApp !== false) {
      const copy = alertCopy(threshold);
      await transaction.notification.create({
        data: {
          userId: contractorId,
          type: "AI_CREDIT_BALANCE_LOW",
          title: copy.title,
          message: copy.message,
          payload: {
            thresholdPercent: threshold,
            actionUrl: "/contractor/subscriptions",
          },
        },
      });
    }
  }
  return deliveries.map(({ id }) => id);
}

export async function sendAiCreditBalanceAlertEmails(
  deliveryIds: string[],
): Promise<void> {
  if (!deliveryIds.length || !isAiCreditBalanceAlertsEnabled()) return;

  const candidates = await prisma.aiCreditAlertDelivery.findMany({
    where: { id: { in: deliveryIds }, emailAttemptedAt: null },
    select: {
      id: true,
      thresholdPercent: true,
      contractor: {
        select: {
          email: true,
          notifyMessageEmail: true,
          autoPilotSettings: {
            select: { notifyLowCreditEmail: true },
          },
        },
      },
    },
  });
  for (const candidate of candidates) {
    const attemptAt = new Date();
    const claimed = await prisma.aiCreditAlertDelivery.updateMany({
      where: { id: candidate.id, emailAttemptedAt: null },
      data: { emailAttemptedAt: attemptAt },
    });
    if (claimed.count !== 1) continue;
    if (
      candidate.contractor.notifyMessageEmail !== true ||
      candidate.contractor.autoPilotSettings?.notifyLowCreditEmail !== true ||
      !isSendableEmail(candidate.contractor.email)
    ) {
      continue;
    }

    if (!isAiCreditAlertThreshold(candidate.thresholdPercent)) {
      throw new Error("AI_CREDIT_ALERT_THRESHOLD_INVALID");
    }
    const threshold = candidate.thresholdPercent;
    const copy = alertCopy(threshold);
    const baseUrl =
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.NEXT_PUBLIC_BASE_URL ||
      "https://www.quotexbert.com";
    const result = await sendSharedEmail({
      to: candidate.contractor.email,
      subject: copy.title,
      html: `<p>${copy.message}</p><p><a href="${baseUrl}/contractor/subscriptions">Review AI credits and usage</a></p>`,
      text: `${copy.message}\n\nReview AI credits and usage: ${baseUrl}/contractor/subscriptions`,
    });
    if (!result.success) {
      console.error("[AI CREDIT ALERT] Email delivery failed", {
        deliveryId: candidate.id,
      });
    }
  }
}

export async function processAiCreditBalanceAlerts(
  contractorId: string,
): Promise<void> {
  if (
    !isAiCreditBalanceAlertsEnabled() ||
    !isContractorAutoPilotDatabaseReady()
  ) {
    return;
  }
  const deliveryIds = await prisma.$transaction((transaction) =>
    createAiCreditBalanceAlerts(transaction, contractorId),
  );
  const pendingDeliveryIds = await prisma.aiCreditAlertDelivery.findMany({
    where: { contractorId, emailAttemptedAt: null },
    orderBy: { createdAt: "asc" },
    take: 10,
    select: { id: true },
  });
  await sendAiCreditBalanceAlertEmails([
    ...new Set([
      ...deliveryIds,
      ...pendingDeliveryIds.map(({ id }) => id),
    ]),
  ]);
}
