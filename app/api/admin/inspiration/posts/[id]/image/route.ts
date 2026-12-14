import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { isInspirationGalleryReady } from "@/lib/inspiration/feature-flags";
import {
  getInspirationImage,
  normalizeInspirationImage,
} from "@/lib/inspiration/media";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  if (!(await resolveSeoAdmin()))
    return new NextResponse(null, { status: 403 });
  const imageId = request.nextUrl.searchParams.get("image");
  if (imageId && (!isInspirationGalleryReady() || imageId.length > 100)) return new NextResponse(null, { status: 404 });
  try {
    const post = await prisma.inspirationPost.findUnique({
      where: { id: params.id },
      select: { imagePath: true, imageUrl: true },
    });
    if (!post) return new NextResponse(null, { status: 404 });
    const additional = imageId ? await prisma.inspirationPostImage.findFirst({
      where: { id: imageId, postId: params.id }, select: { imagePath: true },
    }) : null;
    if (imageId && !additional) return new NextResponse(null, { status: 404 });
    const imagePath = additional?.imagePath ?? post.imagePath;
    let image: Buffer;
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
      image = await normalizeInspirationImage(await readLimited(result.stream));
    } else if (post.imageUrl && isAllowedPortfolioImageUrl(post.imageUrl)) {
      const response = await fetch(post.imageUrl, {
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      const length = Number(response.headers.get("content-length") || "0");
      const body = response.body;
      if (
        !response.ok ||
        !response.headers.get("content-type")?.startsWith("image/") ||
        length > 4 * 1024 * 1024 ||
        !body
      ) {
        return new NextResponse(null, { status: 404 });
      }
      image = await normalizeInspirationImage(await readLimited(body));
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
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error(
      "[INSPIRATION_ADMIN_IMAGE] Failed to serve preview",
      safeErrorType(error),
    );
    return new NextResponse(null, { status: 404 });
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

function safeErrorType(error: unknown): string {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}
