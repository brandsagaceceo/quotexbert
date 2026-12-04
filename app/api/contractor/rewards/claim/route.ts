import { NextRequest, NextResponse } from "next/server";
import {
  grantContractorRewardInTransaction,
  isContractorRewardError,
  type ContractorRewardType,
} from "@/lib/contractor-rewards";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import { readJsonRequest } from "@/lib/request-json";

const CLAIMABLE_TYPES = new Set<ContractorRewardType>([
  "daily_activity",
  "complete_profile",
]);

export async function POST(request: NextRequest) {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json(
        { error: authResult.error },
        { status: authResult.status },
      );
    }
    const parsedBody = await readJsonRequest(request);
    if (!parsedBody.ok) {
      return NextResponse.json(
        { error: "Request body must be valid JSON." },
        { status: 400 },
      );
    }
    const body = parsedBody.value;
    const type =
      body && typeof body === "object" && "type" in body
        ? body.type
        : undefined;
    if (typeof type !== "string" || !CLAIMABLE_TYPES.has(type as ContractorRewardType)) {
      return NextResponse.json(
        { error: "A valid contractor reward type is required." },
        { status: 400 },
      );
    }

    const result = await prisma.$transaction((transaction) =>
      grantContractorRewardInTransaction(transaction, {
        contractorId: authResult.user.dbUserId,
        type: type as ContractorRewardType,
      }),
    );
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    if (isContractorRewardError(error)) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("Contractor reward claim failed:", error);
    return NextResponse.json(
      { error: "Unable to process this contractor reward." },
      { status: 500 },
    );
  }
}
