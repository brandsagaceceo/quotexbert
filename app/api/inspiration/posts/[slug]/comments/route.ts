import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import {
  canWriteInspirationContent,
  isInspirationFeedEnabled,
} from "@/lib/inspiration/feature-flags";
import { isSafeInspirationText } from "@/lib/inspiration/safety";

export const dynamic = "force-dynamic";
const MAX_COMMENTS_PER_HOUR = 5;

export async function GET(
  request: NextRequest,
  { params }: { params: { slug: string } },
) {
  if (!isInspirationFeedEnabled())
    return NextResponse.json({ error: "Feed disabled." }, { status: 503 });
  const cursor = request.nextUrl.searchParams.get("cursor");
  try {
    const post = await prisma.inspirationPost.findFirst({
      where: {
        slug: params.slug,
        status: "published",
        publishedAt: { not: null },
      },
      select: { id: true, authorId: true },
    });
    if (!post)
      return NextResponse.json({ error: "Post not found." }, { status: 404 });
    const { userId: clerkUserId } = await auth();
    const viewer = clerkUserId
      ? await prisma.user.findFirst({
          where: { OR: [{ id: clerkUserId }, { clerkUserId }] },
          select: { id: true },
        })
      : null;
    const blockedIds = viewer
      ? await prisma.inspirationBlock.findMany({
          where: { OR: [{ blockerId: viewer.id }, { blockedId: viewer.id }] },
          select: { blockerId: true, blockedId: true },
        })
      : [];
    if (
      blockedIds.some(
        (block) =>
          (block.blockerId === viewer?.id &&
            block.blockedId === post.authorId) ||
          (block.blockedId === viewer?.id && block.blockerId === post.authorId),
      )
    ) {
      return NextResponse.json({ error: "Post not found." }, { status: 404 });
    }
    const comments = await prisma.inspirationComment.findMany({
      where: { postId: post.id, status: "published" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: 50,
      select: {
        id: true,
        body: true,
        createdAt: true,
        author: {
          select: {
            id: true,
            displayName: true,
            role: true,
            contractorProfile: {
              select: { companyName: true, isActive: true },
            },
          },
        },
      },
    });
    const hiddenUserIds = new Set(
      blockedIds.map((block) =>
        block.blockerId === viewer?.id ? block.blockedId : block.blockerId,
      ),
    );
    const visibleComments = comments
      .filter((comment) => !hiddenUserIds.has(comment.author.id))
      .map((comment) => ({
        id: comment.id,
        body: comment.body,
        createdAt: comment.createdAt,
        authorName: safeCreatorName(
          comment.author.role === "contractor" &&
            comment.author.contractorProfile?.isActive
            ? comment.author.contractorProfile.companyName
            : null,
          comment.author.displayName,
        ),
      }));
    return NextResponse.json({
      comments: visibleComments,
      nextCursor:
        comments.length === 50
          ? (comments[comments.length - 1]?.id ?? null)
          : null,
    });
  } catch (error) {
    console.error(
      "[INSPIRATION_COMMENTS] Failed to load",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to load comments." },
      { status: 500 },
    );
  }
}

function safeCreatorName(
  companyName: string | null | undefined,
  displayName: string | null | undefined,
): string {
  const candidate = companyName || displayName || "";
  return candidate.length <= 80 && isSafeInspirationText(candidate)
    ? candidate.trim() || "QuoteXbert member"
    : companyName
      ? "Verified contractor"
      : "QuoteXbert member";
}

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
      { error: "Comments are not enabled in this environment." },
      { status: 403 },
    );

  try {
    const body = await request.json();
    const text = typeof body?.body === "string" ? body.body.trim() : "";
    if (!text || text.length > 1000)
      return NextResponse.json(
        { error: "Comments must be between 1 and 1,000 characters." },
        { status: 400 },
      );
    if (!isSafeInspirationText(text)) {
      return NextResponse.json(
        {
          error:
            "Comments cannot include contact details, off-platform links, contact requests, or markup.",
        },
        { status: 400 },
      );
    }
    const post = await prisma.inspirationPost.findFirst({
      where: {
        slug: params.slug,
        status: "published",
        publishedAt: { not: null },
      },
      select: { id: true, authorId: true },
    });
    if (!post)
      return NextResponse.json({ error: "Post not found." }, { status: 404 });
    const block = await prisma.inspirationBlock.findFirst({
      where: {
        OR: [
          { blockerId: authResult.user.dbUserId, blockedId: post.authorId },
          { blockerId: post.authorId, blockedId: authResult.user.dbUserId },
        ],
      },
      select: { blockerId: true },
    });
    if (block)
      return NextResponse.json(
        { error: "Comments are unavailable for this post." },
        { status: 404 },
      );

    const created = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${authResult.user.dbUserId}))`;
      // Serialize eligibility with role changes and contractor-profile creation.
      const [author] = await tx.$queryRaw<
        Array<{ role: string | null; isActive: boolean }>
      >`SELECT "role", "isActive" FROM "users" WHERE "id" = ${authResult.user.dbUserId} FOR UPDATE`;
      if (!author || author.role !== "homeowner" || !author.isActive) {
        throw new HomeownerCommentOnlyError();
      }
      const contractorProfile = await tx.contractorProfile.findUnique({
        where: { userId: authResult.user.dbUserId },
        select: { id: true },
      });
      if (contractorProfile) throw new HomeownerCommentOnlyError();
      const recent = await tx.inspirationComment.count({
        where: {
          authorId: authResult.user.dbUserId,
          createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) },
        },
      });
      if (recent >= MAX_COMMENTS_PER_HOUR) throw new CommentLimitError();
      return tx.inspirationComment.create({
        data: {
          postId: post.id,
          authorId: authResult.user.dbUserId,
          body: text,
        },
        select: { id: true, body: true, createdAt: true },
      });
    });
    return NextResponse.json({ comment: created }, { status: 201 });
  } catch (error) {
    if (error instanceof HomeownerCommentOnlyError)
      return NextResponse.json(
        { error: "Commenting requires an active homeowner account without a contractor profile." },
        { status: 403 },
      );
    if (error instanceof CommentLimitError)
      return NextResponse.json(
        { error: "Please wait before posting more comments." },
        { status: 429 },
      );
    console.error(
      "[INSPIRATION_COMMENTS] Failed to create",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to post this comment." },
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

class CommentLimitError extends Error {}
class HomeownerCommentOnlyError extends Error {}
