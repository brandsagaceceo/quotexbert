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
    if (!["hide", "restore"].includes(body?.action)) {
      return NextResponse.json(
        { error: "Unsupported comment action." },
        { status: 400 },
      );
    }
    const status = body.action === "hide" ? "hidden" : "published";
    const now = new Date();
    const comment = await prisma.$transaction(async (tx) => {
      const updated = await tx.inspirationComment.update({
        where: { id: params.id },
        data: { status, moderatorId: admin.id, moderatedAt: now },
        select: { id: true, postId: true, status: true },
      });
      await tx.inspirationModerationEvent.create({
        data: {
          postId: updated.postId,
          moderatorId: admin.id,
          action: `comment_${body.action}`,
          note: `Comment ${updated.id} was ${body.action === "hide" ? "hidden" : "restored"}.`,
        },
      });
      return updated;
    });
    return NextResponse.json({ comment });
  } catch (error) {
    console.error(
      "[INSPIRATION_COMMENT_MODERATION] Failed",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to update this comment." },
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
