import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { readBoundedFile } from "@/lib/bounded-file-body";
import { authorizePropertyDocuments, documentHeaders, MAX_PROPERTY_DOCUMENT_BYTES } from "@/lib/homeowner-property-documents";
import { isPropertyDocumentReconciliationEnabled, PROPERTY_DOCUMENT_UPLOAD_GRACE_MS } from "@/lib/homeowner-property-document-reconciliation";
import { validateOriginalPhoto } from "@/lib/image-optimization";
import { prisma } from "@/lib/prisma";
import { getHomeownerDocument, uploadHomeownerDocument } from "@/lib/upload";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string; documentId: string }> };
class DocumentConflict extends Error {}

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
    if (!isPropertyDocumentReconciliationEnabled())
      return NextResponse.json({ error: "Private file uploads are unavailable until storage cleanup is enabled." }, { status: 503, headers: documentHeaders });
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
    await prisma.$transaction(async (tx) => {
      await tx.homeownerPropertyDocumentObject.create({
        data: { documentId, propertyId: id, nextCheckAt: new Date(Date.now() + PROPERTY_DOCUMENT_UPLOAD_GRACE_MS) },
      });
      const claimed = await tx.homeownerPropertyDocument.updateMany({
        where: { ...actor.where, state: "pending" }, data: { state: "uploading" },
      });
      if (claimed.count !== 1) throw new DocumentConflict();
    });
    await uploadHomeownerDocument(bytes, id, documentId, actor.document.contentType);
    await prisma.$transaction(async (tx) => {
      const object = await tx.homeownerPropertyDocumentObject.updateMany({
        where: { documentId, propertyId: id, state: "pending" },
        data: { state: "attached", nextCheckAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
      });
      if (object.count !== 1) throw new DocumentConflict();
      const saved = await tx.homeownerPropertyDocument.updateMany({
        where: { ...actor.where, state: "uploading" }, data: { state: "active" },
      });
      if (saved.count !== 1) throw new DocumentConflict();
    });
    return NextResponse.json({ success: true }, { headers: documentHeaders });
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
