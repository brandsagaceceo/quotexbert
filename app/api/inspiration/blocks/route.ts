import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import { isSafeInspirationText } from "@/lib/inspiration/safety";

export const dynamic = "force-dynamic";

export async function GET() {
  const authResult = await resolveAuthUser();
  if ("error" in authResult)
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status },
    );
  try {
    const blocks = await prisma.inspirationBlock.findMany({
      where: { blockerId: authResult.user.dbUserId },
      orderBy: { createdAt: "desc" },
      select: {
        blockedId: true,
        createdAt: true,
        blocked: {
          select: {
            displayName: true,
            role: true,
            contractorProfile: {
              select: { companyName: true, isActive: true },
            },
          },
        },
      },
    });
    return NextResponse.json({
      blocks: blocks.map((block) => ({
        creatorId: block.blockedId,
        name: safeName(
          block.blocked.role === "contractor" &&
            block.blocked.contractorProfile?.isActive
            ? block.blocked.contractorProfile.companyName
            : block.blocked.displayName || "QuoteXbert member",
        ),
        createdAt: block.createdAt,
      })),
    });
  } catch (error) {
    console.error(
      "[INSPIRATION_BLOCKS] Failed to list blocked creators",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to load blocked creators." },
      { status: 500 },
    );
  }

  function safeName(value: string) {
    return value.length <= 80 && isSafeInspirationText(value)
      ? value
      : "QuoteXbert member";
  }
}

export async function DELETE(request: NextRequest) {
  const authResult = await resolveAuthUser();
  if ("error" in authResult)
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status },
    );
  if (!canWriteInspirationContent())
    return NextResponse.json(
      { error: "Feed settings are not enabled in this environment." },
      { status: 403 },
    );
  try {
    const body = await request.json();
    const creatorId = typeof body?.creatorId === "string" ? body.creatorId : "";
    if (!creatorId || creatorId === authResult.user.dbUserId) {
      return NextResponse.json(
        { error: "Choose a valid creator." },
        { status: 400 },
      );
    }
    await prisma.inspirationBlock.deleteMany({
      where: { blockerId: authResult.user.dbUserId, blockedId: creatorId },
    });
    return NextResponse.json({ unblocked: true });
  } catch (error) {
    console.error(
      "[INSPIRATION_BLOCKS] Failed to unblock creator",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to unblock this creator." },
      { status: 500 },
    );
  }
}

function safeErrorType(error: unknown): string {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}
