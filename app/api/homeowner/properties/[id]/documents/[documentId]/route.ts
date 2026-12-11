import { NextResponse } from "next/server";
import { readBoundedFile } from "@/lib/bounded-file-body";
import { authorizePropertyDocuments, documentHeaders, MAX_PROPERTY_DOCUMENT_BYTES } from "@/lib/homeowner-property-documents";
import { validateOriginalPhoto } from "@/lib/image-optimization";
import { prisma } from "@/lib/prisma";
import { deleteHomeownerDocument, getHomeownerDocument, uploadHomeownerDocument } from "@/lib/upload";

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
    if (actor.document.state !== "pending")
      return NextResponse.json({ error: "This document cannot be uploaded again." }, { status: 409, headers: documentHeaders });
    if (request.headers.get("content-type") !== actor.document.contentType)
      return NextResponse.json({ error: "The file type does not match the document." }, { status: 400, headers: documentHeaders });
    const bytes = await readBoundedFile(request, MAX_PROPERTY_DOCUMENT_BYTES);
    if (!bytes) return NextResponse.json({ error: "Choose a non-empty file up to 5 MB." }, { status: 400, headers: documentHeaders });
    try {
      if (actor.document.contentType === "application/pdf") {
        if (bytes.length < 8 || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error("INVALID_PDF_HEADER");
      } else {
        await validateOriginalPhoto(bytes, MAX_PROPERTY_DOCUMENT_BYTES, actor.document.contentType);
      }
    } catch (error) {
      console.error("[PROPERTY DOCUMENTS] File validation failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
      return NextResponse.json({ error: "The file could not be validated." }, { status: 400, headers: documentHeaders });
    }
    const claimed = await prisma.homeownerPropertyDocument.updateMany({
      where: { ...actor.where, state: "pending" }, data: { state: "uploading" },
    });
    if (claimed.count !== 1) return NextResponse.json({ error: "The document changed. Refresh and try again." }, { status: 409, headers: documentHeaders });
    await uploadHomeownerDocument(bytes, id, documentId, actor.document.contentType);
    const saved = await prisma.homeownerPropertyDocument.updateMany({
      where: { ...actor.where, state: "uploading" }, data: { state: "active" },
    });
    if (saved.count !== 1) throw new Error("DOCUMENT_UPLOAD_STATE_CHANGED");
    return NextResponse.json({ success: true }, { headers: documentHeaders });
  } catch (error) {
    console.error("[PROPERTY DOCUMENTS] Upload failed", error);
    return NextResponse.json({ error: "The upload could not be confirmed. Refresh the list and contact support if it remains in progress." }, { status: 500, headers: documentHeaders });
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  try {
    const { id, documentId } = await params;
    const actor = await lookup(id, documentId);
    if ("response" in actor) return actor.response;
    if (actor.document.state === "uploading")
      return NextResponse.json({ error: "An upload is in progress or its outcome is uncertain. Contact support before removing it." }, { status: 409, headers: documentHeaders });
    if (!["pending", "active", "deleting"].includes(actor.document.state)) throw new Error("INVALID_DOCUMENT_STATE");
    if (actor.document.state === "pending") {
      const removed = await prisma.homeownerPropertyDocument.deleteMany({ where: { ...actor.where, state: "pending" } });
      if (removed.count !== 1) return NextResponse.json({ error: "The document changed. Refresh and try again." }, { status: 409, headers: documentHeaders });
      return NextResponse.json({ success: true }, { headers: documentHeaders });
    }
    const claimed = await prisma.homeownerPropertyDocument.updateMany({
      where: { ...actor.where, state: actor.document.state }, data: { state: "deleting" },
    });
    if (claimed.count !== 1) return NextResponse.json({ error: "The document changed. Refresh and try again." }, { status: 409, headers: documentHeaders });
    await deleteHomeownerDocument(id, documentId);
    await prisma.homeownerPropertyDocument.deleteMany({ where: { ...actor.where, state: "deleting" } });
    return NextResponse.json({ success: true }, { headers: documentHeaders });
  } catch (error) {
    console.error("[PROPERTY DOCUMENTS] Delete failed", error);
    return NextResponse.json({ error: "Deletion could not be confirmed. Refresh the list and retry." }, { status: 500, headers: documentHeaders });
  }
}
