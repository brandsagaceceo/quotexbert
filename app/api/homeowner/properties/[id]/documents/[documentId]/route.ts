import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { authorizePropertyDocuments, documentHeaders } from "@/lib/homeowner-property-documents";
import { isPropertyDocumentReconciliationEnabled } from "@/lib/homeowner-property-document-reconciliation";
import { DocumentConflict, uploadPropertyDocument } from "@/lib/homeowner-property-document-upload";
import { prisma } from "@/lib/prisma";
import { getHomeownerDocument } from "@/lib/upload";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string; documentId: string }> };

async function lookup(id: string, documentId: string) {
  const actor = await authorizePropertyDocuments(id);
  if (actor.response) return { response: actor.response };
  const where = { id: documentId, property: actor.where };
  const document = await prisma.homeownerPropertyDocument.findFirst({ where });
  if (!document) return { response: NextResponse.json({ error: "Document not found." }, { status: 404, headers: documentHeaders }) };
  return { where, document };
}

export async function GET(_request: Request, { params }: Context) {
  try {
    const { id, documentId } = await params;
    const actor = await lookup(id, documentId);
    if ("response" in actor) return actor.response;
    if (actor.document.state !== "active")
      return NextResponse.json({ error: "Document is not available." }, { status: 404, headers: documentHeaders });
    const file = await getHomeownerDocument(id, documentId);
    if (!file?.stream) return NextResponse.json({ error: "Document not found in storage." }, { status: 404, headers: documentHeaders });
    if (file.blob.contentType !== actor.document.contentType) throw new Error("DOCUMENT_CONTENT_TYPE_MISMATCH");
    const extension = actor.document.contentType === "application/pdf" ? "pdf" : actor.document.contentType.slice(6).replace("jpeg", "jpg");
    return new NextResponse(file.stream, { headers: {
      ...documentHeaders, "Content-Type": actor.document.contentType,
      "Content-Disposition": `attachment; filename="quotexbert-document.${extension}"`,
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
    } });
  } catch (error) {
    console.error("[PROPERTY DOCUMENTS] Download failed", error);
    return NextResponse.json({ error: "Unable to download the document." }, { status: 500, headers: documentHeaders });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id, documentId } = await params;
    const actor = await lookup(id, documentId);
    if ("response" in actor) return actor.response;
    return await uploadPropertyDocument(request, { propertyId: id, documentId, document: actor.document, where: actor.where });
  } catch (error) {
    if (error instanceof DocumentConflict || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"))
      return NextResponse.json({ error: "The document changed. Refresh and review it." }, { status: 409, headers: documentHeaders });
    console.error("[PROPERTY DOCUMENTS] Upload failed", error);
    return NextResponse.json({ error: "The upload could not be confirmed. Refresh the list before retrying or removing it." }, { status: 500, headers: documentHeaders });
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  try {
    const { id, documentId } = await params;
    const actor = await lookup(id, documentId);
    if ("response" in actor) return actor.response;
    if (!["pending", "uploading", "active", "deleting"].includes(actor.document.state)) throw new Error("INVALID_DOCUMENT_STATE");
    if (actor.document.state === "pending") {
      const removed = await prisma.homeownerPropertyDocument.deleteMany({ where: { ...actor.where, state: "pending" } });
      if (removed.count !== 1) return NextResponse.json({ error: "The document changed. Refresh and try again." }, { status: 409, headers: documentHeaders });
      return NextResponse.json({ success: true }, { headers: documentHeaders });
    }
    if (!isPropertyDocumentReconciliationEnabled())
      return NextResponse.json({ error: "File removal is unavailable until storage cleanup is enabled." }, { status: 503, headers: documentHeaders });
    await prisma.$transaction(async (tx) => {
      const object = await tx.homeownerPropertyDocumentObject.updateMany({
        where: { documentId, propertyId: id, state: { in: ["pending", "attached", "deleting"] } },
        data: { state: "deleting", nextCheckAt: new Date() },
      });
      if (object.count !== 1) throw new DocumentConflict();
      const removed = await tx.homeownerPropertyDocument.deleteMany({
        where: { ...actor.where, state: { in: ["uploading", "active", "deleting"] } },
      });
      if (removed.count !== 1) throw new DocumentConflict();
    });
    return NextResponse.json({ success: true, cleanupQueued: true }, { headers: documentHeaders });
  } catch (error) {
    if (error instanceof DocumentConflict)
      return NextResponse.json({ error: "The document changed or is not registered. Refresh and contact support if needed." }, { status: 409, headers: documentHeaders });
    console.error("[PROPERTY DOCUMENTS] Delete failed", error);
    return NextResponse.json({ error: "Removal could not be confirmed. Refresh the list before retrying." }, { status: 500, headers: documentHeaders });
  }
}
