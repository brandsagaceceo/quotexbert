import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (
    !isAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isScheduledPublishingEnabled()) {
    return NextResponse.json({
      skipped: "Scheduled inspiration publishing is disabled.",
    });
  }

  const now = new Date();
  try {
    const duePosts = await prisma.inspirationPost.findMany({
      where: {
        status: "scheduled",
        scheduledFor: { lte: now },
        approvedAt: { not: null },
        moderatedAt: { not: null },
        moderatorId: { not: null },
        ownershipConfirmedAt: { not: null },
        publicationPermissionAt: { not: null },
        imageRightsSource: { in: ["owned", "licensed", "ai_generated"] },
        OR: [{ imagePath: { not: null } }, { imageUrl: { not: null } }],
      },
      orderBy: { scheduledFor: "asc" },
      take: 25,
      select: { id: true, moderatorId: true },
    });

    let publishedCount = 0;
    for (const candidate of duePosts) {
      const published = await prisma.$transaction(async (tx) => {
        const update = await tx.inspirationPost.updateMany({
          where: {
            id: candidate.id,
            status: "scheduled",
            scheduledFor: { lte: now },
            approvedAt: { not: null },
            moderatedAt: { not: null },
            moderatorId: { not: null },
            ownershipConfirmedAt: { not: null },
            publicationPermissionAt: { not: null },
            imageRightsSource: { in: ["owned", "licensed", "ai_generated"] },
            OR: [{ imagePath: { not: null } }, { imageUrl: { not: null } }],
          },
          data: { status: "published", publishedAt: now, scheduledFor: null },
        });
        if (update.count !== 1) return false;

        await tx.inspirationModerationEvent.create({
          data: {
            postId: candidate.id,
            moderatorId: candidate.moderatorId!,
            action: "scheduled_publish",
            note: "Previously approved post published at its scheduled time.",
          },
        });
        await tx.inspirationContentBundle.updateMany({
          where: { postId: candidate.id },
          data: { status: "published", publishedAt: now, scheduledFor: null },
        });
        return true;
      });
      if (published) publishedCount += 1;
    }

    return NextResponse.json({ publishedCount });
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

function isScheduledPublishingEnabled() {
  if (!isInspirationFeedEnabled()) return false;
  if (process.env.VERCEL_ENV === "production") {
    return (
      process.env.INSPIRATION_SCHEDULED_PUBLISHING_ENABLED === "true" &&
      process.env.INSPIRATION_SCHEDULED_PUBLISHING_LIVE_APPROVED === "true"
    );
  }
  return (
    process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" &&
    process.env.INSPIRATION_PREVIEW_WRITES_ENABLED === "true"
  );
}

function isAuthorized(
  authorization: string | null,
  secret: string | undefined,
) {
  if (!secret || !authorization?.startsWith("Bearer ")) return false;
  const expected = Buffer.from(secret);
  const supplied = Buffer.from(authorization.slice("Bearer ".length));
  return (
    expected.length === supplied.length && timingSafeEqual(expected, supplied)
  );
}
