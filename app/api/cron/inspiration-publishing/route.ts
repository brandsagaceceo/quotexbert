import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { prisma } from "@/lib/prisma";
import { isInspirationScheduledPublishingEnabled } from "@/lib/inspiration/feature-flags";
import { isEligibleScheduledPost } from "@/lib/inspiration/scheduled-publishing";
import { reviewedInspirationImageWhere } from "@/lib/inspiration/safety";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const authError = authorizeCron(request);
  if (authError) return authError;
  if (!isInspirationScheduledPublishingEnabled()) {
    return NextResponse.json({
      skipped: "Scheduled inspiration publishing is disabled.",
    });
  }

  const now = new Date();
  try {
    const candidates = await prisma.inspirationPost.findMany({
      where: {
        status: "scheduled",
        scheduledFor: { lte: now },
        approvedAt: { not: null },
        moderatedAt: { not: null },
        moderatorId: { not: null },
        ownershipConfirmedAt: { not: null },
        publicationPermissionAt: { not: null },
        ...reviewedInspirationImageWhere,
      },
      orderBy: { scheduledFor: "asc" },
      take: 25,
      select: {
        id: true,
        title: true,
        caption: true,
        imageAlt: true,
        updatedAt: true,
        moderatorId: true,
        clientPermissionAt: true,
        author: { select: { role: true } },
      },
    });

    let publishedCount = 0;
    for (const post of candidates) {
      if (!post.moderatorId || !isEligibleScheduledPost(post)) continue;
      const moderatorId = post.moderatorId;
      const published = await prisma.$transaction(async (tx) => {
        const updated = await tx.inspirationPost.updateMany({
          where: {
            id: post.id,
            status: "scheduled",
            scheduledFor: { lte: now },
            updatedAt: post.updatedAt,
          },
          data: { status: "published", publishedAt: now, scheduledFor: null },
        });
        if (updated.count !== 1) return false;
        await tx.inspirationModerationEvent.create({
          data: {
            postId: post.id,
            moderatorId,
            action: "scheduled_publish",
            note: "Previously approved post published at its scheduled time.",
          },
        });
        await tx.inspirationContentBundle.updateMany({
          where: { postId: post.id },
          data: { status: "published", publishedAt: now, scheduledFor: null },
        });
        return true;
      });
      if (published) publishedCount++;
    }
    return NextResponse.json({
      publishedCount,
      checkedCount: candidates.length,
    });
  } catch (error) {
    const errorType =
      error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
        ? error.name
        : "Error";
    console.error(
      "[INSPIRATION_PUBLISH_CRON] Scheduled publishing failed",
      errorType,
    );
    return NextResponse.json(
      { error: "Scheduled inspiration publishing failed." },
      { status: 500 },
    );
  }
}
