import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isInspirationFeedEnabled, isInspirationGalleryReady } from "@/lib/inspiration/feature-flags";
import { reviewedInspirationImageWhere } from "@/lib/inspiration/safety";
import {
  getInspirationImage,
  normalizeInspirationImage,
} from "@/lib/inspiration/media";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: { slug: string } },
) {
  if (!isInspirationFeedEnabled())
    return new NextResponse(null, { status: 404 });
  const requestedVariant = request.nextUrl.searchParams.get("variant");
  const imageId = request.nextUrl.searchParams.get("image");
  if (imageId && (!isInspirationGalleryReady() || imageId.length > 100)) return new NextResponse(null, { status: 404 });
  const variant =
    requestedVariant === "feed" || requestedVariant === "feed-small"
      ? requestedVariant
      : "full";
  try {
    const post = await prisma.inspirationPost.findFirst({
      where: {
        slug: params.slug,
        status: "published",
        publishedAt: { not: null },
        ...reviewedInspirationImageWhere,
      },
      select: { imagePath: true, imageUrl: true },
    });
    if (!post) return new NextResponse(null, { status: 404 });
    const additional = imageId ? await prisma.inspirationPostImage.findFirst({
      where: { id: imageId, post: { slug: params.slug, status: "published", publishedAt: { not: null }, ...reviewedInspirationImageWhere }, reviewedAt: { not: null }, reviewedBy: { not: null } },
      select: { imagePath: true },
    }) : null;
    if (imageId && !additional) return new NextResponse(null, { status: 404 });

    let image: Buffer;
    const imagePath = additional?.imagePath ?? post.imagePath;
    if (imagePath) {
      const result = await getInspirationImage(imagePath);
      if (
        !result ||
        !result.stream ||
        typeof result.blob.contentType !== "string" ||
        !result.blob.contentType.startsWith("image/")
      ) {
        return new NextResponse(null, { status: 404 });
      }
      image = await normalizeInspirationImage(
        await readLimited(result.stream),
        variant,
      );
    } else {
      return new NextResponse(null, { status: 404 });
    }

    async function readLimited(
      stream: ReadableStream<Uint8Array>,
    ): Promise<Buffer> {
      const reader = stream.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          length += value.byteLength;
          if (length > 4 * 1024 * 1024) throw new Error("IMAGE_SIZE_INVALID");
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      return Buffer.concat(chunks);
    }

    return new NextResponse(new Uint8Array(image), {
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(image.byteLength),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error(
      "[INSPIRATION_IMAGE] Failed to serve approved image",
      safeErrorType(error),
    );
    return new NextResponse(null, { status: 404 });
  }
}

function safeErrorType(error: unknown): string {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}
