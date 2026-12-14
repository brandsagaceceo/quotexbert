import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { isInspirationFeedEnabled, isInspirationGalleryReady } from "@/lib/inspiration/feature-flags";
import {
  isSafeInspirationProduct,
  isSafeInspirationText,
  safeInspirationCreatorName,
  safeInspirationText,
  reviewedInspirationImageWhere,
} from "@/lib/inspiration/safety";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: { slug: string } },
) {
  if (!isInspirationFeedEnabled()) {
    return NextResponse.json(
      { error: "The inspiration feed is not enabled yet." },
      { status: 503 },
    );
  }
  try {
    const { userId: clerkUserId } = await auth();
    const viewer = clerkUserId
      ? await prisma.user.findFirst({
          where: { OR: [{ id: clerkUserId }, { clerkUserId }] },
          select: {
            id: true,
            role: true,
            isActive: true,
            contractorProfile: { select: { id: true } },
          },
        })
      : null;
    const post = await prisma.inspirationPost.findFirst({
      where: {
        slug: params.slug,
        status: "published",
        publishedAt: { not: null },
        ...reviewedInspirationImageWhere,
      },
      select: {
        id: true,
        slug: true,
        title: true,
        caption: true,
        category: true,
        contentType: true,
        imageAlt: true,
        ...(isInspirationGalleryReady() ? { additionalImages: { where: { reviewedAt: { not: null }, reviewedBy: { not: null } }, orderBy: { position: "asc" as const }, select: { id: true, position: true } } } : {}),
        aiGenerated: true,
        beforeAfter: true,
        relatedBlogSlug: true,
        publishedAt: true,
        authorId: true,
        author: {
          select: {
            id: true,
            displayName: true,
            role: true,
            contractorProfile: {
              select: {
                companyName: true,
                slug: true,
                verified: true,
                isActive: true,
              },
            },
          },
        },
        products: {
          where: {
            product: {
              active: true,
              editorialStatus: "approved",
              verificationStatus: "verified",
            },
          },
          select: {
            product: {
              select: {
                id: true,
                name: true,
                merchant: true,
                category: true,
                trackingUrl: true,
                description: true,
                destinationUrl: true,
              },
            },
          },
        },
        _count: {
          select: {
            likes: true,
            comments: { where: { status: "published" } },
          },
        },
      },
    });
    if (!post)
      return NextResponse.json({ error: "Post not found." }, { status: 404 });
    if (viewer && viewer.id !== post.authorId) {
      const blocked = await prisma.inspirationBlock.findFirst({
        where: {
          OR: [
            { blockerId: viewer.id, blockedId: post.authorId },
            { blockerId: post.authorId, blockedId: viewer.id },
          ],
        },
        select: { blockerId: true },
      });
      if (blocked)
        return NextResponse.json({ error: "Post not found." }, { status: 404 });
    }

    const [liked, saved, following, comments, viewerBlocks] = await Promise.all(
      [
        viewer
          ? prisma.inspirationPostLike.findUnique({
              where: { postId_userId: { postId: post.id, userId: viewer.id } },
              select: { postId: true },
            })
          : null,
        viewer
          ? prisma.inspirationPostSave.findUnique({
              where: { postId_userId: { postId: post.id, userId: viewer.id } },
              select: { postId: true },
            })
          : null,
        viewer
          ? prisma.inspirationFollow.findUnique({
              where: {
                followerId_creatorId: {
                  followerId: viewer.id,
                  creatorId: post.authorId,
                },
              },
              select: { creatorId: true },
            })
          : null,
        prisma.inspirationComment.findMany({
          where: { postId: post.id, status: "published" },
          orderBy: { createdAt: "asc" },
          take: 100,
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
        }),
        viewer
          ? prisma.inspirationBlock.findMany({
              where: {
                OR: [{ blockerId: viewer.id }, { blockedId: viewer.id }],
              },
              select: { blockerId: true, blockedId: true },
            })
          : [],
      ],
    );
    const hiddenCommenterIds = new Set(
      viewerBlocks.map((block) =>
        block.blockerId === viewer?.id ? block.blockedId : block.blockerId,
      ),
    );

    const contractor =
      post.author.role === "contractor" &&
      post.author.contractorProfile?.isActive
        ? post.author.contractorProfile
        : null;
    const extraImages = (post as typeof post & { additionalImages?: { id: string; position: number }[] }).additionalImages ?? [];
    const imageUrl = `/api/inspiration/posts/${encodeURIComponent(post.slug)}/image`;
    return NextResponse.json(
      {
        post: {
          id: post.id,
          slug: post.slug,
          title: safeInspirationText(post.title, "Renovation inspiration"),
          caption: safeInspirationText(
            post.caption,
            "Description unavailable pending review.",
          ),
          category: post.category,
          contentType: post.contentType,
          imageAlt: safeInspirationText(
            post.imageAlt,
            "Renovation inspiration",
          ),
          imageUrl,
          images: [imageUrl, ...extraImages.map((image) => `${imageUrl}?image=${encodeURIComponent(image.id)}`)],
          aiGenerated: post.aiGenerated,
          beforeAfter: post.beforeAfter,
          comparisonAvailable: post.beforeAfter && extraImages[0]?.position === 1,
          relatedBlogSlug: post.relatedBlogSlug,
          publishedAt: post.publishedAt,
          creator: {
            id: post.author.id,
            name: safeInspirationCreatorName(
              contractor?.companyName,
              post.author.displayName,
            ),
            profileUrl: `/feed/creators/${encodeURIComponent(post.author.id)}`,
            verified: contractor?.verified ?? false,
          },
          products: post.products
            .map(({ product }) => product)
            .filter(isSafeInspirationProduct),
          likeCount: post._count.likes,
          commentCount: post._count.comments,
          liked: Boolean(liked),
          saved: Boolean(saved),
          followingCreator: Boolean(following),
          commentPermission: !clerkUserId
            ? "sign-in"
            : viewer?.role === "homeowner" &&
                viewer.isActive &&
                !viewer.contractorProfile
              ? "allowed"
              : "homeowner-only",
          comments: comments
            .filter(
              (comment) =>
                !hiddenCommenterIds.has(comment.author.id) &&
                isSafeInspirationText(comment.body),
            )
            .map((comment) => ({
              id: comment.id,
              body: comment.body,
              createdAt: comment.createdAt,
              authorName: safeInspirationCreatorName(
                comment.author.role === "contractor" &&
                  comment.author.contractorProfile?.isActive
                  ? comment.author.contractorProfile.companyName
                  : null,
                comment.author.displayName,
              ),
            })),
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error(
      "[INSPIRATION_POST] Failed to load detail",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to load this inspiration post." },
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
