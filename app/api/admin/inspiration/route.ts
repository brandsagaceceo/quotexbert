import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";
import { inspirationPublisherName } from "@/lib/inspiration/safety";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await resolveSeoAdmin()))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const [posts, reports, products, bundles, comments, counts] =
      await Promise.all([
        prisma.inspirationPost.findMany({
          where: {
            status: {
              in: ["pending", "published", "scheduled", "hidden", "rejected"],
            },
          },
          orderBy: [{ status: "asc" }, { createdAt: "desc" }],
          take: 100,
          select: {
            id: true,
            slug: true,
            title: true,
            caption: true,
            category: true,
            contentType: true,
            imageAlt: true,
            imageRightsSource: true,
            aiGenerated: true,
            beforeAfter: true,
            status: true,
            relatedBlogSlug: true,
            scheduledFor: true,
            ownershipConfirmedAt: true,
            publicationPermissionAt: true,
            clientPermissionAt: true,
            createdAt: true,
            author: {
              select: {
                id: true,
                email: true,
                role: true,
                displayName: true,
                contractorProfile: {
                  select: { companyName: true, isActive: true },
                },
              },
            },
            products: {
              select: {
                productId: true,
                product: {
                  select: { name: true, editorialStatus: true, active: true },
                },
              },
            },
          },
        }),
        prisma.inspirationReport.findMany({
          where: { status: "pending" },
          orderBy: { createdAt: "asc" },
          take: 100,
          select: {
            id: true,
            reason: true,
            details: true,
            createdAt: true,
            post: {
              select: { id: true, slug: true, title: true, status: true },
            },
            reporter: { select: { id: true, displayName: true } },
          },
        }),
        prisma.affiliateProduct.findMany({
          orderBy: [{ editorialStatus: "asc" }, { updatedAt: "desc" }],
          take: 100,
          select: {
            id: true,
            productIdentifier: true,
            asin: true,
            name: true,
            merchant: true,
            category: true,
            destinationUrl: true,
            trackingUrl: true,
            description: true,
            relatedBlogSlug: true,
            verificationStatus: true,
            editorialStatus: true,
            active: true,
            lastVerifiedAt: true,
            createdAt: true,
          },
        }),
        prisma.inspirationContentBundle.findMany({
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            id: true,
            status: true,
            caption: true,
            articleUpdateDraft: true,
            imagePrompt: true,
            imageAlt: true,
            shareTitle: true,
            shareDescription: true,
            relatedBlogSlug: true,
            imageRightsSource: true,
            scheduledFor: true,
            publishedAt: true,
            failureType: true,
            createdAt: true,
            product: {
              select: {
                id: true,
                name: true,
                description: true,
                destinationUrl: true,
                trackingUrl: true,
                relatedBlogSlug: true,
                verificationStatus: true,
                editorialStatus: true,
                active: true,
              },
            },
            article: {
              select: { id: true, slug: true, title: true, status: true },
            },
            post: {
              select: { id: true, slug: true, title: true, status: true },
            },
          },
        }),
        prisma.inspirationComment.findMany({
          where: { status: { in: ["published", "hidden"] } },
          orderBy: { createdAt: "desc" },
          take: 100,
          select: {
            id: true,
            body: true,
            status: true,
            createdAt: true,
            post: { select: { id: true, slug: true, title: true } },
            author: { select: { id: true, displayName: true, role: true } },
          },
        }),
        prisma.inspirationPost.groupBy({
          by: ["status"],
          _count: { _all: true },
        }),
      ]);

    return NextResponse.json({
      enabled: isInspirationFeedEnabled(),
      posts: posts.map((post) => ({
        ...post,
        previewUrl: `/api/admin/inspiration/posts/${encodeURIComponent(post.id)}/image`,
        creatorName: inspirationPublisherName(
          post.author.role,
          post.author.role === "contractor" &&
            post.author.contractorProfile?.isActive
            ? post.author.contractorProfile.companyName
            : null,
          post.author.displayName,
          post.author.email,
        ),
      })),
      reports,
      products,
      bundles,
      comments,
      postCounts: Object.fromEntries(
        counts.map((group) => [group.status, group._count._all]),
      ),
    });
  } catch (error) {
    console.error(
      "[INSPIRATION_ADMIN] Failed to load content queue",
      safeErrorType(error),
    );
    if (isMissingInspirationSchema(error)) {
      return NextResponse.json(
        {
          error:
            "The inspiration feed database migration has not been applied.",
        },
        { status: 503 },
      );
    }
    return NextResponse.json(
      { error: "Unable to load the inspiration review queue." },
      { status: 500 },
    );
  }
}

function isMissingInspirationSchema(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      (error.code === "P2021" || error.code === "P2022"),
  );
}

function safeErrorType(error: unknown): string {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}
