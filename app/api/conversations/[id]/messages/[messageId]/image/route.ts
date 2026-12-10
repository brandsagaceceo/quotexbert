import { NextRequest, NextResponse } from "next/server";
import { conversationImageFromAttachments } from "@/lib/conversations/attachments";
import { optimizeDisplayPhoto } from "@/lib/image-optimization";
import { canUseMarketplaceTestConversation } from "@/lib/marketplace-test-isolation";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import { getConversationImage } from "@/lib/upload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; messageId: string }> },
) {
  try {
    const auth = await resolveAuthUser();
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
    const { id, messageId } = await params;
    const message = await prisma.conversationMessage.findFirst({
      where: { id: messageId, conversationId: id },
      select: {
        attachments: true,
        conversation: {
          select: {
            homeownerId: true,
            contractorId: true,
            job: { select: { homeownerId: true, isSeeded: true, title: true } },
          },
        },
      },
    });
    if (!message ||
      (message.conversation.homeownerId !== auth.user.dbUserId &&
        message.conversation.contractorId !== auth.user.dbUserId) ||
      (message.conversation.job.isSeeded &&
        !canUseMarketplaceTestConversation(message.conversation.job, message.conversation))) {
      return NextResponse.json({ error: "Image not found." }, { status: 404 });
    }
    const pathname = conversationImageFromAttachments(message.attachments, id);
    if (!pathname) return NextResponse.json({ error: "Image not found." }, { status: 404 });
    const image = await getConversationImage(pathname, id);
    if (!image?.stream) return NextResponse.json({ error: "Image not found." }, { status: 404 });
    const contentType = image.blob.contentType;
    if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(contentType)) {
      return NextResponse.json({ error: "Unsupported image type." }, { status: 415 });
    }
    const headers = {
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    };
    if (request.nextUrl.searchParams.get("variant") === "thumbnail") {
      const reader = image.stream.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 5 * 1024 * 1024) throw new Error("IMAGE_SIZE_INVALID");
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const thumbnail = await optimizeDisplayPhoto(Buffer.concat(chunks), {
        maxBytes: 5 * 1024 * 1024,
        width: 960,
        height: 960,
        declaredType: contentType,
      });
      return new NextResponse(new Uint8Array(thumbnail), {
        headers: { ...headers, "Content-Type": "image/webp" },
      });
    }
    return new NextResponse(image.stream, { headers: { ...headers, "Content-Type": contentType } });
  } catch (error) {
    console.error("[CONVERSATION IMAGE] Unable to load image", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json({ error: "Unable to load image." }, { status: 500 });
  }
}
