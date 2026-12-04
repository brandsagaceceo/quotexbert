import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  isLeadCreditWalletError,
  unlockVerifiedLeadWithCredits,
} from "@/lib/lead-credit-wallet";
import { resolveAuthUser } from "@/lib/server-auth";
import { readJsonRequest } from "@/lib/request-json";

export async function POST(request: NextRequest) {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json(
        { error: authResult.error },
        { status: authResult.status },
      );
    }
    const actor = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      select: { id: true, role: true, isActive: true },
    });
    if (!actor || actor.role !== "contractor" || !actor.isActive) {
      return NextResponse.json(
        { error: "Active contractor access is required." },
        { status: 403 },
      );
    }

    const parsedBody = await readJsonRequest(request);
    if (!parsedBody.ok) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const body = parsedBody.value;
    const leadId =
      body && typeof body === "object" && "leadId" in body
        ? body.leadId
        : undefined;
    const expectedCost =
      body && typeof body === "object" && "creditCost" in body
        ? body.creditCost
        : undefined;
    if (typeof leadId !== "string" || !leadId.trim()) {
      return NextResponse.json(
        { error: "A lead ID is required." },
        { status: 400 },
      );
    }
    if (
      expectedCost !== undefined &&
      (typeof expectedCost !== "number" ||
        !Number.isSafeInteger(expectedCost) ||
        expectedCost <= 0)
    ) {
      return NextResponse.json(
        { error: "The displayed credit cost is invalid. Refresh the job board." },
        { status: 400 },
      );
    }

    const result = await unlockVerifiedLeadWithCredits(
      actor.id,
      leadId,
      prisma,
      expectedCost,
    );
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    if (isLeadCreditWalletError(error)) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("Lead credit unlock request failed:", error);
    return NextResponse.json(
      { error: "Unable to unlock this lead." },
      { status: 500 },
    );
  }
}
