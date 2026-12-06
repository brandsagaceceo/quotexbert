import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  isLeadCreditRefundsEnabled,
  isLeadCreditsEnabled,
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
  if (!isLeadCreditsEnabled()) {
    return NextResponse.json(
      { error: "Lead credits are not enabled in this environment." },
      { status: 503 },
    );
  }

  const refundReportingEnabled = isLeadCreditRefundsEnabled();
  const wallet = await prisma.leadCreditWallet.findUnique({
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
          leadId: true,
          note: true,
          createdAt: true,
        },
      },
    },
  });

  const unlockIds = (wallet?.entries ?? [])
    .filter((entry) => entry.kind === "lead_unlock")
    .map((entry) => entry.id);
  let refunds: { refundOfTransactionId: string | null }[] = [];
  let requests: {
    id: string;
    leadCreditTransactionId: string | null;
    status: string;
  }[] = [];
  if (refundReportingEnabled && unlockIds.length) {
    [refunds, requests] = await Promise.all([
      prisma.leadCreditTransaction.findMany({
        where: { refundOfTransactionId: { in: unlockIds } },
        select: { refundOfTransactionId: true },
      }),
      prisma.leadCreditRefundRequest.findMany({
        where: { leadCreditTransactionId: { in: unlockIds } },
        select: { id: true, leadCreditTransactionId: true, status: true },
      }),
    ]);
  }
  const refundedIds = new Set(
    refunds.flatMap((entry) =>
      entry.refundOfTransactionId ? [entry.refundOfTransactionId] : [],
    ),
  );
  const requestsByTransaction = new Map(
    requests.flatMap((entry) =>
      entry.leadCreditTransactionId
        ? [
            [
              entry.leadCreditTransactionId,
              { id: entry.id, status: entry.status },
            ] as const,
          ]
        : [],
    ),
  );

  return NextResponse.json({
    balanceCredits: wallet?.balanceCredits ?? 0,
    refundReportingEnabled,
    transactions: (wallet?.entries ?? []).map((entry) => ({
      ...entry,
      refunded: refundedIds.has(entry.id),
      refundRequest: requestsByTransaction.get(entry.id) ?? null,
    })),
  });
}
