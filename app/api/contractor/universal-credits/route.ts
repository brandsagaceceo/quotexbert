import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  isUniversalCreditsEnabled,
  isUniversalLeadCreditRefundsDatabaseReady,
  isUniversalLeadCreditRefundsEnabled,
} from "@/lib/credit-flags";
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
  if (!isUniversalCreditsEnabled()) {
    return NextResponse.json(
      { error: "Universal credits are not enabled in this environment." },
      { status: 503 },
    );
  }

  const wallet = await prisma.universalCreditWallet.findUnique({
    where: { contractorId: authResult.user.dbUserId },
    select: {
      leadBalanceCredits: true,
      aiBalanceCredits: true,
      entries: {
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          kind: true,
          source: true,
          creditsDelta: true,
          purpose: true,
          leadId: true,
          usageId: true,
          refundOfTransactionId: true,
          note: true,
          metadata: true,
          createdAt: true,
        },
      },
    },
  });
  const unlockIds = (wallet?.entries ?? [])
    .filter(
      (entry) =>
        entry.kind === "lead_unlock" &&
        entry.purpose === "lead" &&
        entry.leadId !== null,
    )
    .map((entry) => entry.id);
  let refundedIds = new Set<string>();
  let requestsByTransaction = new Map<string, { id: string; status: string }>();
  if (unlockIds.length) {
    const refunds = await prisma.universalCreditTransaction.findMany({
      where: { refundOfTransactionId: { in: unlockIds } },
      select: { refundOfTransactionId: true },
    });
    refundedIds = new Set(
      refunds.flatMap((entry) =>
        entry.refundOfTransactionId ? [entry.refundOfTransactionId] : [],
      ),
    );
  }
  if (
    unlockIds.length &&
    isUniversalLeadCreditRefundsDatabaseReady()
  ) {
    const requests = await prisma.leadCreditRefundRequest.findMany({
      where: { universalCreditTransactionId: { in: unlockIds } },
      select: {
        id: true,
        status: true,
        universalCreditTransactionId: true,
      },
    });
    requestsByTransaction = new Map(
      requests.flatMap((entry) =>
        entry.universalCreditTransactionId
          ? [
              [
                entry.universalCreditTransactionId,
                { id: entry.id, status: entry.status },
              ] as const,
            ]
          : [],
      ),
    );
  }

  return NextResponse.json({
    balanceCredits:
      (wallet?.leadBalanceCredits ?? 0) + (wallet?.aiBalanceCredits ?? 0),
    leadBalanceCredits: wallet?.leadBalanceCredits ?? 0,
    aiBalanceCredits: wallet?.aiBalanceCredits ?? 0,
    refundReportingEnabled: isUniversalLeadCreditRefundsEnabled(),
    transactions:
      wallet?.entries.map((entry) => ({
        ...entry,
        receiptUrl:
          entry.metadata &&
          typeof entry.metadata === "object" &&
          !Array.isArray(entry.metadata) &&
          "receiptUrl" in entry.metadata &&
          typeof entry.metadata.receiptUrl === "string" &&
          isStripeInvoiceUrl(entry.metadata.receiptUrl)
            ? entry.metadata.receiptUrl
            : null,
        refunded: refundedIds.has(entry.id),
        refundRequest:
          requestsByTransaction.get(entry.id) ?? null,
      })) ?? [],
  });
}

function isStripeInvoiceUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.hostname === "stripe.com" || url.hostname.endsWith(".stripe.com"))
    );
  } catch {
    return false;
  }
}
