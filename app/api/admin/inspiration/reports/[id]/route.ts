import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  const admin = await resolveSeoAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canWriteInspirationContent())
    return NextResponse.json(
      { error: "Moderation writes require an enabled, isolated environment." },
      { status: 403 },
    );
  try {
    const body = await request.json();
    if (!["resolve", "dismiss"].includes(body?.action)) {
      return NextResponse.json(
        { error: "Unsupported report action." },
        { status: 400 },
      );
    }
    const status = body.action === "resolve" ? "resolved" : "dismissed";
    const report = await prisma.$transaction(async (tx) => {
      const updated = await tx.inspirationReport.update({
        where: { id: params.id },
        data: { status, reviewedBy: admin.id, reviewedAt: new Date() },
        select: { id: true, postId: true, status: true },
      });
      await tx.inspirationModerationEvent.create({
        data: {
          postId: updated.postId,
          moderatorId: admin.id,
          action: `report_${status}`,
          note: `Report ${updated.id} reviewed.`,
        },
      });
      return updated;
    });
    return NextResponse.json({ report });
  } catch (error) {
    console.error(
      "[INSPIRATION_REPORT] Failed to moderate",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to update this report." },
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
