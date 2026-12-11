import { NextResponse } from "next/server";
import { authorizeJobProgressPhotos } from "@/lib/job-progress-photos";
import { projectHeaders } from "@/lib/job-project-participants";
import { MAX_PROPERTY_DOCUMENT_BYTES } from "@/lib/homeowner-property-documents";
import { optimizeDisplayPhoto } from "@/lib/image-optimization";
import { prisma } from "@/lib/prisma";
import { getHomeownerDocument } from "@/lib/upload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string; documentId: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { id, documentId } = await params;
    const actor = await authorizeJobProgressPhotos(id);
    if (actor.response) return actor.response;
    const share = await prisma.jobProgressPhotoShare.findFirst({
      where: { documentId, jobId: id, contractorId: actor.contractorId, jobVersion: actor.job.updatedAt, document: actor.documentWhere },
      select: { document: { select: { contentType: true } } },
    });
    if (!share) return NextResponse.json({ error: "Photo not found." }, { status: 404, headers: projectHeaders });
    const photo = await getHomeownerDocument(actor.propertyId, documentId);
    if (!photo?.stream) return NextResponse.json({ error: "Photo not found in storage." }, { status: 404, headers: projectHeaders });
    if (photo.blob.contentType !== share.document.contentType) throw new Error("PHOTO_CONTENT_TYPE_MISMATCH");
    if (new URL(request.url).searchParams.get("variant") === "thumbnail") {
      const reader = photo.stream.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_PROPERTY_DOCUMENT_BYTES) throw new Error("PHOTO_SIZE_INVALID");
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const thumbnail = await optimizeDisplayPhoto(Buffer.concat(chunks), {
        maxBytes: MAX_PROPERTY_DOCUMENT_BYTES, width: 960, height: 960, declaredType: share.document.contentType,
      });
      return new NextResponse(new Uint8Array(thumbnail), { headers: {
        ...projectHeaders, "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      } });
    }
    return new NextResponse(photo.stream, { headers: {
      ...projectHeaders, "Content-Type": share.document.contentType, "Content-Disposition": "attachment",
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
    } });
  } catch (error) {
    console.error("[JOB PROGRESS PHOTOS] Download failed", error);
    return NextResponse.json({ error: "Unable to download the photo." }, { status: 500, headers: projectHeaders });
  }
}
