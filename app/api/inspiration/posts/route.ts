import { NextRequest, NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import {
  INSPIRATION_CATEGORIES,
  INSPIRATION_CONTENT_TYPES,
} from "@/lib/inspiration/constants";
import {
  getInspirationImageValidationIssue,
  INSPIRATION_IMAGE_VALIDATION_MESSAGES,
} from "@/lib/inspiration/image-validation";
import {
  canWriteInspirationContent,
  isInspirationFeedEnabled,
  areInspirationCollectionsReady,
  isInspirationGalleryReady,
  canUploadInspirationGallery,
} from "@/lib/inspiration/feature-flags";
import {
  uploadInspirationImage,
  newInspirationImagePath,
  deleteInspirationImage,
  downloadPortfolioImage,
} from "@/lib/inspiration/media";
import {
  isSafeInspirationProduct,
  safeInspirationCreatorName,
  safeInspirationText,
  reviewedInspirationImageWhere,
  isSafeInspirationText,
  normalizeInspirationSlug,
} from "@/lib/inspiration/safety";

const PAGE_SIZE = 12;
const MAX_POSTS_PER_DAY = 3;

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!isInspirationFeedEnabled()) {
    return NextResponse.json(
      { error: "The inspiration feed is not enabled yet." },
      { status: 503 },
    );
  }

  try {
    const category = request.nextUrl.searchParams.get("category") || "all";
    const search = request.nextUrl.searchParams.get("q")?.trim() || "";
    const cursor = request.nextUrl.searchParams.get("cursor");
    const creatorId = request.nextUrl.searchParams.get("creator");
    const savedOnly = request.nextUrl.searchParams.get("saved") === "1";
    const followingOnly = request.nextUrl.searchParams.get("following") === "1";
    const collectionId = request.nextUrl.searchParams.get("collection");
    if (collectionId && (!areInspirationCollectionsReady() || !savedOnly || collectionId.length > 100)) {
      return NextResponse.json({ error: "Collection is unavailable." }, { status: 400 });
    }
    if (
      category !== "all" &&
      !INSPIRATION_CATEGORIES.some((item) => item.id === category)
    ) {
      return NextResponse.json(
        { error: "Unknown feed category." },
        { status: 400 },
      );
    }
    if (search.length > 80) {
      return NextResponse.json(
        { error: "Search must be 80 characters or fewer." },
        { status: 400 },
      );
    }

    const authResult = await resolveAuthUser();
    const viewerId = "error" in authResult ? null : authResult.user.dbUserId;
    if ((savedOnly || followingOnly) && !viewerId) {
      return NextResponse.json(
        { error: "Sign in to see saved posts or followed creators." },
        { status: 401 },
      );
    }
    const blocked = viewerId
      ? await prisma.inspirationBlock.findMany({
          where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
          select: { blockerId: true, blockedId: true },
        })
      : [];
    const blockedIds = blocked.map((item) =>
      item.blockerId === viewerId ? item.blockedId : item.blockerId,
    );
    const where = {
      status: "published",
      publishedAt: { not: null },
      ...reviewedInspirationImageWhere,
      ...(category === "all" ? {} : { category }),
      ...(creatorId || search
        ? {
            AND: [
              ...(creatorId ? [{ authorId: creatorId }] : []),
              ...(search
                ? [
                    {
                      OR: [
                        { title: { contains: search, mode: "insensitive" as const } },
                        { caption: { contains: search, mode: "insensitive" as const } },
                        { imageAlt: { contains: search, mode: "insensitive" as const } },
                      ],
                    },
                  ]
                : []),
            ],
          }
        : {}),
      ...(blockedIds.length ? { authorId: { notIn: blockedIds } } : {}),
      ...(followingOnly && viewerId
        ? {
            author: {
              inspirationFollowsReceived: { some: { followerId: viewerId } },
            },
          }
        : {}),
      ...(savedOnly && viewerId
        ? { saves: { some: { userId: viewerId, ...(collectionId ? { collectionItems: { some: { collectionId, userId: viewerId } } } : {}) } } }
        : {}),
    };
    const posts = await prisma.inspirationPost.findMany({
      where,
      orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: PAGE_SIZE + 1,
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
                destinationUrl: true,
                description: true,
              },
            },
          },
        },
        comments: {
          where: {
            status: "published",
            ...(blockedIds.length ? { authorId: { notIn: blockedIds } } : {}),
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 2,
          select: {
            id: true,
            body: true,
            author: {
              select: {
                displayName: true,
                role: true,
                contractorProfile: {
                  select: { companyName: true, isActive: true },
                },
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
        ...(viewerId
          ? {
              likes: { where: { userId: viewerId }, select: { userId: true } },
              saves: { where: { userId: viewerId }, select: { userId: true } },
            }
          : {}),
      },
    });

    const hasMore = posts.length > PAGE_SIZE;
    const items = posts.slice(0, PAGE_SIZE);
    const creatorIds = [...new Set(items.map((item) => item.authorId))];
    const followed =
      viewerId && creatorIds.length
        ? await prisma.inspirationFollow.findMany({
            where: { followerId: viewerId, creatorId: { in: creatorIds } },
            select: { creatorId: true },
          })
        : [];
    const followedIds = new Set(followed.map((item) => item.creatorId));

    return NextResponse.json(
      {
        posts: items.map((post) => {
          const contractor =
            post.author.role === "contractor" &&
            post.author.contractorProfile?.isActive
              ? post.author.contractorProfile
              : null;
          const userState = post as typeof post & {
            likes?: { userId: string }[];
            saves?: { userId: string }[];
            additionalImages?: { id: string; position: number }[];
          };
          const imageUrl = `/api/inspiration/posts/${encodeURIComponent(post.slug)}/image?variant=feed`;
          return {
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
            images: [imageUrl, ...(userState.additionalImages ?? []).map((image) => `${imageUrl}&image=${encodeURIComponent(image.id)}`)],
            aiGenerated: post.aiGenerated,
            beforeAfter: post.beforeAfter,
            comparisonAvailable: post.beforeAfter && userState.additionalImages?.[0]?.position === 1,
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
            comments: post.comments
              .filter((comment) => isSafeInspirationText(comment.body))
              .map((comment) => ({
                id: comment.id,
                body: comment.body,
                authorName: safeInspirationCreatorName(
                  comment.author.role === "contractor" &&
                    comment.author.contractorProfile?.isActive
                    ? comment.author.contractorProfile.companyName
                    : null,
                  comment.author.displayName,
                ),
              })),
            liked: Boolean(userState.likes?.length),
            saved: Boolean(userState.saves?.length),
            followingCreator: followedIds.has(post.authorId),
          };
        }),
        nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null,
        collectionsAvailable: areInspirationCollectionsReady(),
        galleryAvailable: canUploadInspirationGallery(),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error(
      "[INSPIRATION_FEED] Failed to load posts",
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
      { error: "Unable to load the inspiration feed." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const authResult = await resolveAuthUser();
  if ("error" in authResult) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status },
    );
  }
  if (!canWriteInspirationContent()) {
    return NextResponse.json(
      { error: "Inspiration posting is not enabled in this environment." },
      { status: 403 },
    );
  }

  let uploadedPath: string | null = null;
  const uploadedExtras: string[] = [];
  try {
    const user = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      select: {
        id: true,
        role: true,
        isActive: true,
        contractorProfile: { select: { id: true, isActive: true } },
      },
    });
    if (
      !user ||
      !user.isActive ||
      !["homeowner", "contractor"].includes(user.role || "") ||
      (user.role === "contractor" &&
        (!user.contractorProfile || !user.contractorProfile.isActive))
    ) {
      return NextResponse.json(
        { error: "An active homeowner or contractor account is required." },
        { status: 403 },
      );
    }
    const form = await request.formData();
    const title = readText(form, "title", 120);
    const caption = readText(form, "caption", 1800);
    const category = readText(form, "category", 80);
    const imageAlt = readText(form, "imageAlt", 220);
    const contentType =
      readText(form, "contentType", 40) ||
      (user.role === "contractor" ? "contractor" : "homeowner");
    const portfolioItemId = readText(form, "portfolioItemId", 80);
    const file = form.get("file");
    const additionalFiles = form.getAll("additionalFiles");
    const ownershipConfirmed = form.get("ownershipConfirmed") === "true";
    const publicationPermissionConfirmed =
      form.get("publicationPermissionConfirmed") === "true";
    const clientPermissionConfirmed =
      form.get("clientPermissionConfirmed") === "true";
    const beforeAfter =
      form.get("beforeAfter") === "true" || contentType === "before_after";
    if (additionalFiles.length && (!canUploadInspirationGallery() || portfolioItemId || additionalFiles.length > 4 || additionalFiles.some((item) => !(item instanceof File)))) {
      return NextResponse.json({ error: "Additional photos are unavailable or invalid." }, { status: 400 });
    }
    if (beforeAfter && additionalFiles.length && form.get("genuineBeforeAfterConfirmed") !== "true") {
      return NextResponse.json({ error: "Confirm the first two photos show the same project before and after renovation." }, { status: 400 });
    }
    for (const extra of additionalFiles) {
      if (!(extra instanceof File)) return NextResponse.json({ error: "Invalid additional photo." }, { status: 400 });
      const issue = getInspirationImageValidationIssue(extra);
      if (issue) return NextResponse.json({ error: INSPIRATION_IMAGE_VALIDATION_MESSAGES[issue] }, { status: issue === "too_large" ? 413 : 400 });
    }

    if (
      !title ||
      !caption ||
      !imageAlt ||
      !category ||
      !INSPIRATION_CATEGORIES.some((item) => item.id === category)
    ) {
      return NextResponse.json(
        {
          error:
            "A title, caption, image description and valid category are required.",
        },
        { status: 400 },
      );
    }
    if (
      !INSPIRATION_CONTENT_TYPES.includes(
        contentType as (typeof INSPIRATION_CONTENT_TYPES)[number],
      )
    ) {
      return NextResponse.json(
        { error: "Unsupported post type." },
        { status: 400 },
      );
    }
    if (
      !isSafeInspirationText(title) ||
      !isSafeInspirationText(caption) ||
      !isSafeInspirationText(imageAlt)
    ) {
      return NextResponse.json(
        {
          error:
            "Descriptions cannot contain contact details, off-platform links, contact requests, or markup.",
        },
        { status: 400 },
      );
    }
    if (!ownershipConfirmed || !publicationPermissionConfirmed) {
      return NextResponse.json(
        {
          error:
            "Confirm image ownership and permission for public QuoteXbert display.",
        },
        { status: 400 },
      );
    }
    if (user.role === "contractor" && !clientPermissionConfirmed) {
      return NextResponse.json(
        {
          error:
            "Confirm the client authorized public use of the completed-project image.",
        },
        { status: 400 },
      );
    }
    if (
      user.role === "homeowner" &&
      !["homeowner", "diy", "before_after", "tip"].includes(contentType)
    ) {
      return NextResponse.json(
        { error: "Homeowner posts must be project or DIY inspiration." },
        { status: 400 },
      );
    }
    if (
      user.role === "contractor" &&
      !["contractor", "before_after", "tip"].includes(contentType)
    ) {
      return NextResponse.json(
        {
          error:
            "Contractor posts must use approved portfolio content or completed-work photos.",
        },
        { status: 400 },
      );
    }
    if (beforeAfter && contentType !== "before_after") {
      return NextResponse.json(
        {
          error:
            "Before-and-after posts must use the before-and-after content type.",
        },
        { status: 400 },
      );
    }

    let portfolioImageUrl: string | null = null;
    let galleryPaths: string[] = [];
    if (portfolioItemId) {
      if (user.role !== "contractor" || !user.contractorProfile) {
        return NextResponse.json(
          {
            error:
              "Only the portfolio owner can reuse a contractor portfolio image.",
          },
          { status: 403 },
        );
      }
      const item = await prisma.portfolioItem.findFirst({
        where: {
          id: portfolioItemId,
          contractorId: user.contractorProfile.id,
          isPublic: true,
        },
        select: { id: true, imageUrl: true, afterImages: true },
      });
      if (!item) {
        return NextResponse.json(
          {
            error:
              "The portfolio image is not public or is not owned by this contractor.",
          },
          { status: 404 },
        );
      }
      portfolioImageUrl = item.imageUrl;
      if (!portfolioImageUrl) {
        const afterImages = parseStringArray(item.afterImages);
        portfolioImageUrl = afterImages[0] || null;
      }
      if (
        !portfolioImageUrl ||
        !isAllowedPortfolioImageUrl(portfolioImageUrl)
      ) {
        return NextResponse.json(
          {
            error:
              "Choose an existing public portfolio image stored on QuoteXbert.",
          },
          { status: 400 },
        );
      }
      uploadedPath = await uploadInspirationImage(
        await downloadPortfolioImage(portfolioImageUrl),
        user.id,
      );
      portfolioImageUrl = null;
    } else {
      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "Upload one JPEG, PNG or WebP inspiration image." },
          { status: 400 },
        );
      }
      const imageIssue = getInspirationImageValidationIssue(file);
      if (imageIssue) {
        return NextResponse.json(
          { error: INSPIRATION_IMAGE_VALIDATION_MESSAGES[imageIssue] },
          { status: imageIssue === "too_large" ? 413 : 400 },
        );
      }
      if (additionalFiles.length) {
        galleryPaths = Array.from({ length: additionalFiles.length + 1 }, () => newInspirationImagePath(user.id));
        await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
          const currentUser = await tx.user.findUnique({ where: { id: user.id }, select: { isActive: true } });
          if (!currentUser?.isActive) throw new InactiveInspirationAccountError();
          await tx.inspirationImageObject.createMany({
            data: galleryPaths.map((pathname) => ({
              pathname, ownerId: user.id, state: "pending",
              nextCheckAt: new Date(Date.now() + 60 * 60 * 1000),
            })),
          });
        });
      }
      uploadedPath = await uploadInspirationImage(
        Buffer.from(await file.arrayBuffer()),
        user.id,
        galleryPaths[0],
      );
    }
    for (const [index, extra] of additionalFiles.entries()) {
      if (extra instanceof File) uploadedExtras.push(await uploadInspirationImage(Buffer.from(await extra.arrayBuffer()), user.id, galleryPaths[index + 1]));
    }

    const createdAt = new Date();
    const slugBase =
      normalizeInspirationSlug(title) || "renovation-inspiration";
    const slug = `${slugBase}-${nanoid(8).toLowerCase()}`;
    const post = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
      if (isInspirationGalleryReady()) {
        const currentUser = await tx.user.findUnique({ where: { id: user.id }, select: { isActive: true } });
        if (!currentUser?.isActive) throw new InactiveInspirationAccountError();
      }
      const recentPosts = await tx.inspirationPost.count({
        where: {
          authorId: user.id,
          createdAt: {
            gte: new Date(createdAt.getTime() - 24 * 60 * 60 * 1000),
          },
        },
      });
      if (recentPosts >= MAX_POSTS_PER_DAY) {
        throw new PostingLimitError();
      }
      const created = await tx.inspirationPost.create({
        data: {
          slug,
          authorId: user.id,
          portfolioItemId: portfolioItemId || null,
          title,
          caption,
          category,
          contentType,
          imagePath: uploadedPath,
          imageUrl: portfolioImageUrl,
          imageAlt,
          imageRightsSource: portfolioItemId
            ? "contractor_portfolio"
            : "user_upload",
          beforeAfter,
          ownershipConfirmedAt: createdAt,
          publicationPermissionAt: createdAt,
          clientPermissionAt: user.role === "contractor" ? createdAt : null,
          status: "pending",
          ...(uploadedExtras.length ? { additionalImages: { create: uploadedExtras.map((imagePath, index) => ({ imagePath, position: index + 1 })) } } : {}),
        },
        select: { id: true, slug: true, status: true },
      });
      if (galleryPaths.length) {
        const attached = await tx.inspirationImageObject.updateMany({
          where: { pathname: { in: galleryPaths }, ownerId: user.id, state: "pending" },
          data: { state: "attached" },
        });
        if (attached.count !== galleryPaths.length) throw new Error("INSPIRATION_IMAGE_REGISTRY_CONFLICT");
      }
      return created;
    });

    return NextResponse.json(
      {
        post,
        message:
          "Your post is in the privacy and content review queue. It will not be public until approved.",
      },
      { status: 201 },
    );
  } catch (error) {
    for (const imagePath of uploadedExtras) {
      await deleteInspirationImage(imagePath).catch((cleanupError) => console.error("[INSPIRATION_POST] Upload cleanup failed", safeErrorType(cleanupError)));
    }
    if (uploadedPath) {
      await deleteInspirationImage(uploadedPath).catch((cleanupError) => {
        console.error(
          "[INSPIRATION_POST] Upload cleanup failed",
          safeErrorType(cleanupError),
        );
      });
    }
    if (error instanceof PostingLimitError) {
      return NextResponse.json(
        { error: "You can submit up to three posts per day." },
        { status: 429 },
      );
    }
    if (error instanceof InactiveInspirationAccountError) {
      return NextResponse.json({ error: "An active account is required to submit inspiration." }, { status: 403 });
    }
    if (error instanceof Error && error.message === "IMAGE_FORMAT_INVALID") {
      return NextResponse.json(
        {
          error:
            "This file is not a readable JPEG, PNG, or WebP image. Choose a valid image.",
        },
        { status: 400 },
      );
    }
    if (error instanceof Error && error.message === "PORTFOLIO_IMAGE_INVALID") {
      return NextResponse.json(
        {
          error: "The portfolio image could not be copied for private review.",
        },
        { status: 400 },
      );
    }
    if (error instanceof Error && error.message === "IMAGE_SIZE_INVALID") {
      return NextResponse.json(
        {
          error: "Images must be 4 MB or smaller. Choose a smaller image.",
        },
        { status: 413 },
      );
    }
    console.error(
      "[INSPIRATION_POST] Failed to create post",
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
      { error: "Unable to submit the inspiration post." },
      { status: 500 },
    );
  }
}

function readText(form: FormData, key: string, maxLength: number): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function parseStringArray(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) &&
      parsed.every((item) => typeof item === "string")
      ? parsed
      : [];
  } catch {
    return [];
  }
}

function isAllowedPortfolioImageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      url.hostname.endsWith(".public.blob.vercel-storage.com")
    );
  } catch {
    return false;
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

class PostingLimitError extends Error {}
class InactiveInspirationAccountError extends Error {}
