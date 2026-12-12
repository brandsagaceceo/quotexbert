import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import {
  isSafeInspirationText,
  reviewedInspirationImageWhere,
} from "@/lib/inspiration/safety";

export const dynamic = "force-dynamic";
const REPORT_REASONS = new Set([
  "spam",
  "contact_information",
  "privacy",
  "copyright",
  "other",
]);

export async function POST(
  request: NextRequest,
  { params }: { params: { slug: string } },
) {
  const authResult = await resolveAuthUser();
  if ("error" in authResult)
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status },
    );
  if (!canWriteInspirationContent())
    return NextResponse.json(
      { error: "Feed interactions are not enabled in this environment." },
      { status: 403 },
    );

  try {
    const body = await request.json();
    const action = body?.action;
    const active = body?.active;
    if (
      !["like", "save", "follow", "block", "unblock", "report"].includes(action)
    ) {
      return NextResponse.json(
        { error: "Unsupported feed action." },
        { status: 400 },
      );
    }

    const post = await prisma.inspirationPost.findFirst({
      where: {
        slug: params.slug,
        status: "published",
        publishedAt: { not: null },
        ...reviewedInspirationImageWhere,
      },
      select: { id: true, authorId: true },
    });
    if (!post)
      return NextResponse.json({ error: "Post not found." }, { status: 404 });
    const viewerId = authResult.user.dbUserId;
    if (
      post.authorId === viewerId &&
      ["follow", "block", "report"].includes(action)
    ) {
      return NextResponse.json(
        { error: "You cannot perform this action on your own post." },
        { status: 400 },
      );
    }
    if (action !== "unblock") {
      const blocked = await prisma.inspirationBlock.findFirst({
        where: {
          OR: [
            { blockerId: viewerId, blockedId: post.authorId },
            { blockerId: post.authorId, blockedId: viewerId },
          ],
        },
        select: { blockerId: true },
      });
      if (blocked)
        return NextResponse.json(
          { error: "This action is unavailable." },
          { status: 404 },
        );
    }

    if (action === "like" || action === "save") {
      if (typeof active !== "boolean")
        return NextResponse.json(
          { error: "Set active to true or false." },
          { status: 400 },
        );
      if (action === "like") {
        if (active) {
          await prisma.inspirationPostLike.upsert({
            where: { postId_userId: { postId: post.id, userId: viewerId } },
            create: { postId: post.id, userId: viewerId },
            update: {},
          });
        } else {
          await prisma.inspirationPostLike.deleteMany({
            where: { postId: post.id, userId: viewerId },
          });
        }
        return NextResponse.json({
          active,
          count: await prisma.inspirationPostLike.count({
            where: { postId: post.id },
          }),
        });
      }

      if (active) {
        await prisma.inspirationPostSave.upsert({
          where: { postId_userId: { postId: post.id, userId: viewerId } },
          create: { postId: post.id, userId: viewerId },
          update: {},
        });
      } else {
        await prisma.inspirationPostSave.deleteMany({
          where: { postId: post.id, userId: viewerId },
        });
      }
      return NextResponse.json({ active });
    }

    if (action === "follow") {
      if (typeof active !== "boolean")
        return NextResponse.json(
          { error: "Set active to true or false." },
          { status: 400 },
        );
      if (active) {
        await prisma.inspirationFollow.upsert({
          where: {
            followerId_creatorId: {
              followerId: viewerId,
              creatorId: post.authorId,
            },
          },
          create: { followerId: viewerId, creatorId: post.authorId },
          update: {},
        });
      } else {
        await prisma.inspirationFollow.deleteMany({
          where: { followerId: viewerId, creatorId: post.authorId },
        });
      }
      return NextResponse.json({ active });
    }

    if (action === "block" || action === "unblock") {
      if (action === "block") {
        await prisma.$transaction([
          prisma.inspirationBlock.upsert({
            where: {
              blockerId_blockedId: {
                blockerId: viewerId,
                blockedId: post.authorId,
              },
            },
            create: { blockerId: viewerId, blockedId: post.authorId },
            update: {},
          }),
          prisma.inspirationFollow.deleteMany({
            where: {
              OR: [
                { followerId: viewerId, creatorId: post.authorId },
                { followerId: post.authorId, creatorId: viewerId },
              ],
            },
          }),
        ]);
        return NextResponse.json({ blocked: true });
      }
      await prisma.inspirationBlock.deleteMany({
        where: { blockerId: viewerId, blockedId: post.authorId },
      });
      return NextResponse.json({ blocked: false });
    }

    const reason = typeof body?.reason === "string" ? body.reason : "";
    const details =
      typeof body?.details === "string" ? body.details.trim() : "";
    if (
      !REPORT_REASONS.has(reason) ||
      details.length > 1000 ||
      (details && !isSafeInspirationText(details))
    ) {
      return NextResponse.json(
        { error: "Choose a report reason and provide safe, concise details." },
        { status: 400 },
      );
    }
    await prisma.inspirationReport.create({
      data: {
        postId: post.id,
        reporterId: viewerId,
        reason,
        details: details || null,
      },
    });
    return NextResponse.json({ reported: true }, { status: 201 });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return NextResponse.json(
        { error: "You have already reported this post." },
        { status: 409 },
      );
    }
    console.error("[INSPIRATION_ACTION] Failed", safeErrorType(error));
    return NextResponse.json(
      { error: "Unable to complete this feed action." },
      { status: 500 },
    );
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002",
  );
}

function safeErrorType(error: unknown): string {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}
