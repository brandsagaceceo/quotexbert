import { NextResponse } from "next/server";
import { getAiUsageConfiguration } from "@/lib/ai-credit-wallet";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json(
        { error: authResult.error },
        { status: authResult.status },
      );
    }
    const contractor = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      select: { id: true, role: true, isActive: true },
    });
    if (
      !contractor ||
      contractor.role !== "contractor" ||
      !contractor.isActive
    ) {
      return NextResponse.json(
        { error: "Active contractor access is required." },
        { status: 403 },
      );
    }
    return NextResponse.json({ usage: getAiUsageConfiguration() });
  } catch (error) {
    console.error("Contractor AI usage settings request failed:", error);
    return NextResponse.json(
      { error: "Unable to load AI action costs." },
      { status: 500 },
    );
  }
}
