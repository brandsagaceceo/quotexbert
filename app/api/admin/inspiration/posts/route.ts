import { NextRequest, NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import {
  INSPIRATION_CATEGORIES,
  INSPIRATION_CONTENT_TYPES,
} from "@/lib/inspiration/constants";
import {
  deleteInspirationImage,
  uploadInspirationImage,
} from "@/lib/inspiration/media";
import {
  isSafeInspirationText,
  normalizeInspirationSlug,
} from "@/lib/inspiration/safety";
import { blogPostMetadata } from "@/app/blog/blog-metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const RIGHTS_SOURCES = new Set(["owned", "licensed", "ai_generated"]);

export async function POST(request: NextRequest) {
  const admin = await resolveSeoAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canWriteInspirationContent())
    return NextResponse.json(
      { error: "Admin writes require an enabled, isolated environment." },
      { status: 403 },
    );

  let uploadedPath: string | null = null;
  try {
    const form = await request.formData();
    const bundleId = text(form, "bundleId", 80);
    const bundle = bundleId
      ? await prisma.inspirationContentBundle.findUnique({
          where: { id: bundleId },
          select: {
            id: true,
            status: true,
            caption: true,
            imageAlt: true,
            shareTitle: true,
            relatedBlogSlug: true,
            productId: true,
            scheduledFor: true,
          },
        })
      : null;
    if (bundleId && (!bundle || bundle.status !== "pending_review")) {
      return NextResponse.json(
        { error: "Select an AI bundle that is still awaiting review." },
        { status: 409 },
      );
    }
    const title = text(form, "title", 120) || bundle?.shareTitle || "";
    const caption = bundle?.caption || text(form, "caption", 1800);
    const category = text(form, "category", 80);
    const imageAlt = bundle?.imageAlt || text(form, "imageAlt", 220);
    const contentType = bundle
      ? "featured_product"
      : text(form, "contentType", 40);
    const rightsSource = text(form, "imageRightsSource", 40);
    const relatedBlogSlug =
      bundle?.relatedBlogSlug || text(form, "relatedBlogSlug", 100);
    const productIds = bundle?.productId
      ? [bundle.productId]
      : form
          .getAll("productIds")
          .filter((value): value is string => typeof value === "string");
    const file = form.get("file");

    if (
      !(file instanceof File) ||
      !title ||
      !caption ||
      !imageAlt ||
      !INSPIRATION_CATEGORIES.some((item) => item.id === category) ||
      !INSPIRATION_CONTENT_TYPES.includes(
        contentType as (typeof INSPIRATION_CONTENT_TYPES)[number],
      ) ||
      !RIGHTS_SOURCES.has(rightsSource) ||
      !isSafeInspirationText(title) ||
      !isSafeInspirationText(caption) ||
      !isSafeInspirationText(imageAlt)
    ) {
      return NextResponse.json(
        {
          error:
            "Provide safe post text, a valid category, a content type, image, and approved image-rights source.",
        },
        { status: 400 },
      );
    }
    if (contentType === "ai_concept" && rightsSource !== "ai_generated") {
      return NextResponse.json(
        { error: "AI concepts must be clearly labeled as AI-generated." },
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
    const uniqueProductIds = [...new Set(productIds)];
    if (uniqueProductIds.length > 5)
      return NextResponse.json(
        { error: "A post can feature up to five products." },
        { status: 400 },
      );
    const products = uniqueProductIds.length
      ? await prisma.affiliateProduct.findMany({
          where: {
            id: { in: uniqueProductIds },
            active: true,
            editorialStatus: "approved",
            verificationStatus: "verified",
          },
          select: { id: true, relatedBlogSlug: true },
        })
      : [];
    if (products.length !== uniqueProductIds.length) {
      return NextResponse.json(
        {
          error:
            "Only active, verified and editorially approved products can be attached.",
        },
        { status: 400 },
      );
    }
    if (
      contentType === "featured_product" &&
      (products.length === 0 || !relatedBlogSlug)
    ) {
      return NextResponse.json(
        {
          error:
            "Featured product posts require an approved product and a published related blog.",
        },
        { status: 400 },
      );
    }
    if (
      contentType === "featured_product" &&
      products.some((product) => product.relatedBlogSlug !== relatedBlogSlug)
    ) {
      return NextResponse.json(
        {
          error:
            "The post must link to the blog approved for each featured product.",
        },
        { status: 400 },
      );
    }
    if (
      relatedBlogSlug &&
      !(
        Object.prototype.hasOwnProperty.call(
          blogPostMetadata,
          relatedBlogSlug,
        ) ||
        (await prisma.seoArticle.findFirst({
          where: {
            slug: relatedBlogSlug,
            status: "published",
            publishedAt: { not: null },
          },
          select: { id: true },
        }))
      )
    ) {
      return NextResponse.json(
        { error: "The related blog must already be published." },
        { status: 409 },
      );
    }

    uploadedPath = await uploadInspirationImage(
      Buffer.from(await file.arrayBuffer()),
      admin.id,
    );
    const slug = `${normalizeInspirationSlug(title) || "renovation-inspiration"}-${nanoid(8).toLowerCase()}`;
    const post = await prisma.$transaction(async (tx) => {
      const created = await tx.inspirationPost.create({
        data: {
          slug,
          authorId: admin.id,
          title,
          caption,
          category,
          contentType,
          imagePath: uploadedPath,
          imageAlt,
          imageRightsSource: rightsSource,
          aiGenerated: rightsSource === "ai_generated",
          beforeAfter: contentType === "before_after",
          ownershipConfirmedAt: new Date(),
          publicationPermissionAt: new Date(),
          status: "pending",
          relatedBlogSlug: relatedBlogSlug || null,
          scheduledFor: bundle?.scheduledFor || null,
        },
        select: { id: true, slug: true, status: true },
      });
      if (products.length) {
        await tx.inspirationPostProduct.createMany({
          data: products.map((product) => ({
            postId: created.id,
            productId: product.id,
          })),
          skipDuplicates: true,
        });
      }
      await tx.inspirationModerationEvent.create({
        data: {
          postId: created.id,
          moderatorId: admin.id,
          action: "admin_post_created",
          note: `Source: ${rightsSource}.`,
        },
      });
      if (bundle) {
        await tx.inspirationContentBundle.update({
          where: { id: bundle.id },
          data: { postId: created.id, status: "post_pending_review" },
        });
      }
      return created;
    });
    return NextResponse.json(
      { post, message: "Curated post saved for image and editorial review." },
      { status: 201 },
    );
  } catch (error) {
    if (uploadedPath) {
      await deleteInspirationImage(uploadedPath).catch((cleanupError) => {
        console.error(
          "[INSPIRATION_ADMIN_POST] Upload cleanup failed",
          safeErrorType(cleanupError),
        );
      });
    }
    if (error instanceof SyntaxError)
      return NextResponse.json(
        { error: "Invalid form submission." },
        { status: 400 },
      );
    console.error(
      "[INSPIRATION_ADMIN_POST] Failed to create draft",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to save the curated post." },
      { status: 500 },
    );
  }
}

function text(form: FormData, key: string, limit: number): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function safeErrorType(error: unknown): string {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}
