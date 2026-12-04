import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  isLeadCreditWalletError,
  refundLeadCreditUnlock,
} from "@/lib/lead-credit-wallet";
import { resolveAuthUser } from "@/lib/server-auth";
import { readJsonRequest } from "@/lib/request-json";

const REFUND_REASONS = new Set([
  "fake_lead",
  "invalid_lead",
  "cancelled_lead",
  "unreachable_homeowner",
]);

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json(
        { error: authResult.error },
        { status: authResult.status },
      );
    }
    const reviewer = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      select: { id: true, role: true, isActive: true },
    });
    if (!reviewer || reviewer.role !== "admin" || !reviewer.isActive) {
      return NextResponse.json({ error: "Admin access is required." }, { status: 403 });
    }

    const parsedBody = await readJsonRequest(request);
    if (!parsedBody.ok) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const body = parsedBody.value;
    const reason =
      body && typeof body === "object" && "reason" in body
        ? body.reason
        : undefined;
    if (typeof reason !== "string" || !REFUND_REASONS.has(reason)) {
      return NextResponse.json(
        { error: "A valid reviewed refund reason is required." },
        { status: 400 },
      );
    }
    const { id } = await params;
    const result = await refundLeadCreditUnlock({
      unlockId: id,
      reviewerId: reviewer.id,
      reason,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    if (isLeadCreditWalletError(error)) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("Lead credit refund review failed:", error);
    return NextResponse.json(
      { error: "Unable to process the reviewed lead-credit refund." },
      { status: 500 },
    );
  }
}
