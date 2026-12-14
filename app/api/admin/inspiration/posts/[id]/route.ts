import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { canWriteInspirationContent, isInspirationGalleryReady } from "@/lib/inspiration/feature-flags";
import {
  INSPIRATION_IMAGE_REVIEW_MARKER,
  isSafeInspirationText,
} from "@/lib/inspiration/safety";
import { blogPostMetadata } from "@/app/blog/blog-metadata";
import { INSPIRATION_CONTENT_TYPES } from "@/lib/inspiration/constants";

export const dynamic = "force-dynamic";
const CONTENT_TYPES: ReadonlySet<string> = new Set(INSPIRATION_CONTENT_TYPES);

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  const admin = await resolveSeoAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canWriteInspirationContent())
    return NextResponse.json(
      { error: "Admin writes require an enabled, isolated environment." },
      { status: 403 },
    );

  try {
    const raw = await request.text();
    if (raw.length > 10_000)
      return NextResponse.json(
        { error: "Request is too large." },
        { status: 413 },
      );
    const body = JSON.parse(raw);
    const action = body?.action;
    if (!["approve", "reject", "hide", "restore"].includes(action)) {
      return NextResponse.json(
        { error: "Unsupported moderation action." },
        { status: 400 },
      );
    }

    const post = await prisma.inspirationPost.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        slug: true,
        status: true,
        authorId: true,
        imagePath: true,
        imageUrl: true,
        title: true,
        caption: true,
        imageAlt: true,
        ownershipConfirmedAt: true,
        publicationPermissionAt: true,
        clientPermissionAt: true,
        contentType: true,
        ...(isInspirationGalleryReady() ? { additionalImages: { select: { id: true } } } : {}),
      },
    });
    if (!post)
      return NextResponse.json({ error: "Post not found." }, { status: 404 });
    const additionalImages = (post as typeof post & { additionalImages?: { id: string }[] }).additionalImages ?? [];

    const title = typeof body.title === "string" ? body.title.trim() : null;
    const caption =
      typeof body.caption === "string" ? body.caption.trim() : null;
    const relatedBlogSlug =
      typeof body.relatedBlogSlug === "string"
        ? body.relatedBlogSlug.trim() || null
        : null;
    const contentType =
      typeof body.contentType === "string" ? body.contentType : null;
    const hasProductChanges = Array.isArray(body.productIds);
    const productIds =
      hasProductChanges &&
      body.productIds.every((value: unknown) => typeof value === "string")
        ? [...new Set(body.productIds as string[])]
        : [];
    if (
      hasProductChanges &&
      !body.productIds.every((value: unknown) => typeof value === "string")
    ) {
      return NextResponse.json(
        { error: "Product selection must be a list of IDs." },
        { status: 400 },
      );
    }
    if (productIds.length > 5)
      return NextResponse.json(
        { error: "A post can feature up to five approved products." },
        { status: 400 },
      );
    if (
      title !== null &&
      (!title || title.length > 120 || !isSafeInspirationText(title))
    ) {
      return NextResponse.json(
        { error: "The post title contains unsupported content." },
        { status: 400 },
      );
    }
    if (
      caption !== null &&
      (!caption || caption.length > 1800 || !isSafeInspirationText(caption))
    ) {
      return NextResponse.json(
        {
          error:
            "The caption contains contact details, links, or unsupported markup.",
        },
        { status: 400 },
      );
    }
    if (contentType !== null && !CONTENT_TYPES.has(contentType)) {
      return NextResponse.json(
        { error: "Unsupported post type." },
        { status: 400 },
      );
    }
    if (
      relatedBlogSlug &&
      !/^[a-z0-9][a-z0-9-]{0,100}$/.test(relatedBlogSlug)
    ) {
      return NextResponse.json(
        { error: "The related blog slug is invalid." },
        { status: 400 },
      );
    }

    if (action === "approve" || action === "restore") {
      if (additionalImages.length && (!Array.isArray(body.reviewedImageIds) ||
          body.reviewedImageIds.length !== additionalImages.length ||
          additionalImages.some((image) => !body.reviewedImageIds.includes(image.id)))) {
        return NextResponse.json({ error: "Review and confirm every additional image before approval." }, { status: 400 });
      }
      const checks = body.imageReview;
      if (
        checks?.contactDetailsReviewed !== true ||
        checks?.qrCodesReviewed !== true ||
        checks?.businessAdvertisementsReviewed !== true ||
        checks?.privateInformationReviewed !== true ||
        checks?.imageRightsReviewed !== true
      ) {
        return NextResponse.json(
          {
            error:
              "Review contact details, business advertisements, QR codes, private information and image rights before approval.",
          },
          { status: 400 },
        );
      }
      if (
        !post.ownershipConfirmedAt ||
        !post.publicationPermissionAt ||
        !post.imagePath
      ) {
        return NextResponse.json(
          {
            error:
              "Image ownership, publication permission and private image storage must be confirmed. Resubmit older portfolio images for review.",
          },
          { status: 409 },
        );
      }
      if (
        !isSafeInspirationText(title ?? post.title) ||
        !isSafeInspirationText(caption ?? post.caption) ||
        !isSafeInspirationText(post.imageAlt)
      ) {
        return NextResponse.json(
          {
            error:
              "Remove contact or private information from post text before approval; resubmit if the image description is unsafe.",
          },
          { status: 400 },
        );
      }
      const author = await prisma.user.findUnique({
        where: { id: post.authorId },
        select: { role: true },
      });
      if (author?.role === "contractor" && !post.clientPermissionAt) {
        return NextResponse.json(
          {
            error:
              "Client permission is required for contractor project photos.",
          },
          { status: 409 },
        );
      }
    }

    const nextType = contentType || post.contentType;
    const nextBlogSlug =
      relatedBlogSlug ??
      (
        await prisma.inspirationPost.findUnique({
          where: { id: post.id },
          select: { relatedBlogSlug: true },
        })
      )?.relatedBlogSlug ??
      null;
    const selectedProducts = hasProductChanges
      ? productIds.length
        ? await prisma.affiliateProduct.findMany({
            where: {
              id: { in: productIds },
              active: true,
              editorialStatus: "approved",
              verificationStatus: "verified",
            },
            select: { id: true, relatedBlogSlug: true },
          })
        : []
      : (
          await prisma.inspirationPostProduct.findMany({
            where: { postId: post.id },
            select: {
              product: {
                select: {
                  id: true,
                  relatedBlogSlug: true,
                  active: true,
                  editorialStatus: true,
                  verificationStatus: true,
                },
              },
            },
          })
        )
          .map(({ product }) => product)
          .filter(
            (product) =>
              product.active &&
              product.editorialStatus === "approved" &&
              product.verificationStatus === "verified",
          );
    if (productIds.length && selectedProducts.length !== productIds.length) {
      return NextResponse.json(
        {
          error:
            "Only active, verified and editorially approved products can be featured.",
        },
        { status: 400 },
      );
    }
    if (
      nextType === "featured_product" &&
      (selectedProducts.length === 0 || !nextBlogSlug)
    ) {
      return NextResponse.json(
        {
          error:
            "Featured product posts need an approved product and a related blog.",
        },
        { status: 400 },
      );
    }
    if (
      nextType === "featured_product" &&
      selectedProducts.some(
        (product) => product.relatedBlogSlug !== nextBlogSlug,
      )
    ) {
      return NextResponse.json(
        {
          error: "The selected blog must be related to each featured product.",
        },
        { status: 400 },
      );
    }
    if ((action === "approve" || action === "restore") && nextBlogSlug) {
      const blogExists =
        Object.prototype.hasOwnProperty.call(blogPostMetadata, nextBlogSlug) ||
        Boolean(
          await prisma.seoArticle.findFirst({
            where: {
              slug: nextBlogSlug,
              status: "published",
              publishedAt: { not: null },
            },
            select: { id: true },
          }),
        );
      if (!blogExists)
        return NextResponse.json(
          { error: "The linked blog must already be published." },
          { status: 409 },
        );
    }

    const now = new Date();
    const rawSchedule =
      typeof body.scheduledFor === "string" ? body.scheduledFor.trim() : "";
    const scheduledFor = rawSchedule ? new Date(rawSchedule) : null;
    if (
      rawSchedule &&
      (!scheduledFor ||
        !Number.isFinite(scheduledFor.getTime()) ||
        scheduledFor.getTime() < now.getTime() + 5 * 60 * 1000 ||
        scheduledFor.getTime() > now.getTime() + 90 * 24 * 60 * 60 * 1000)
    ) {
      return NextResponse.json(
        {
          error:
            "Choose a schedule time at least five minutes and no more than 90 days from now.",
        },
        { status: 400 },
      );
    }
    if (rawSchedule && action !== "approve" && action !== "restore") {
      return NextResponse.json(
        { error: "Only an approval action can schedule a post." },
        { status: 400 },
      );
    }
    const nextStatus =
      action === "reject"
        ? "rejected"
        : action === "hide"
          ? "hidden"
          : scheduledFor
            ? "scheduled"
            : "published";
    await prisma.$transaction(async (tx) => {
      if (isInspirationGalleryReady() && (action === "approve" || action === "restore")) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${post.authorId}))`;
        const author = await tx.user.findUnique({ where: { id: post.authorId }, select: { isActive: true } });
        if (!author?.isActive) throw new InactiveInspirationAuthorError();
      }
      if ((action === "approve" || action === "restore") && additionalImages.length) {
        await tx.inspirationPostImage.updateMany({
          where: { postId: post.id, id: { in: additionalImages.map((image) => image.id) } },
          data: { reviewedAt: now, reviewedBy: admin.id },
        });
      }
      await tx.inspirationPost.update({
        where: { id: post.id },
        data: {
          ...(title !== null ? { title } : {}),
          ...(caption !== null ? { caption } : {}),
          ...(contentType !== null ? { contentType } : {}),
          ...(relatedBlogSlug !== null ? { relatedBlogSlug } : {}),
          status: nextStatus,
          moderatedAt: now,
          moderatorId: admin.id,
          ...(action === "approve" || action === "restore"
            ? { approvedAt: now }
            : action === "reject"
              ? { approvedAt: null }
              : {}),
          moderationNote:
            typeof body.note === "string"
              ? body.note.trim().slice(0, 1000) || null
              : null,
          scheduledFor: nextStatus === "scheduled" ? scheduledFor : null,
          ...(nextStatus === "published"
            ? post.status === "published"
              ? {}
              : { publishedAt: now }
            : { publishedAt: null }),
        },
      });
      if (hasProductChanges) {
        await tx.inspirationPostProduct.deleteMany({
          where: { postId: post.id },
        });
        if (selectedProducts.length) {
          await tx.inspirationPostProduct.createMany({
            data: selectedProducts.map((product) => ({
              postId: post.id,
              productId: product.id,
            })),
            skipDuplicates: true,
          });
        }
      }
      await tx.inspirationModerationEvent.create({
        data: {
          postId: post.id,
          moderatorId: admin.id,
          action,
          note: [
            typeof body.note === "string" ? body.note.trim().slice(0, 800) : "",
            action === "approve" || action === "restore"
              ? `${INSPIRATION_IMAGE_REVIEW_MARKER} Image review confirmed: no contact details, business advertisements, QR codes or private information; rights verified.`
              : "",
          ]
            .filter(Boolean)
            .join(" "),
        },
      });
      await tx.inspirationContentBundle.updateMany({
        where: { postId: post.id },
        data: {
          status: nextStatus === "scheduled" ? "scheduled" : nextStatus,
          scheduledFor: nextStatus === "scheduled" ? scheduledFor : null,
          publishedAt: nextStatus === "published" ? now : null,
        },
      });
    });
    return NextResponse.json({ success: true, status: nextStatus });
  } catch (error) {
    if (error instanceof SyntaxError)
      return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
    if (error instanceof InactiveInspirationAuthorError)
      return NextResponse.json({ error: "Posts from an inactive account cannot be published." }, { status: 409 });
    console.error("[INSPIRATION_MODERATION] Failed", safeErrorType(error));
    return NextResponse.json(
      { error: "Unable to update this inspiration post." },
      { status: 500 },
    );
  }
}

class InactiveInspirationAuthorError extends Error {}

function safeErrorType(error: unknown): string {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}
