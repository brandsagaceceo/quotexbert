import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAiPrepaidCreditsEnabled } from "@/lib/credit-flags";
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

  return NextResponse.json({
    balanceCredits: wallet?.balanceCredits ?? 0,
    transactions:
      wallet?.entries.map((entry) => ({
        ...entry,
        actualCostMicros: entry.actualCostMicros?.toString() ?? null,
      })) ?? [],
  });
}
