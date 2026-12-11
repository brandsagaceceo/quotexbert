import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { readBoundedFile } from "@/lib/bounded-file-body";
import { documentHeaders, MAX_PROPERTY_DOCUMENT_BYTES } from "@/lib/homeowner-property-documents";
import { isPropertyDocumentReconciliationEnabled, PROPERTY_DOCUMENT_UPLOAD_GRACE_MS } from "@/lib/homeowner-property-document-reconciliation";
import { validateOriginalPhoto } from "@/lib/image-optimization";
import { prisma } from "@/lib/prisma";
import { uploadHomeownerDocument } from "@/lib/upload";

export class DocumentConflict extends Error {}

export async function uploadPropertyDocument(
  request: Request,
  input: { propertyId: string; documentId: string; document: { state: string; contentType: string }; where: Prisma.HomeownerPropertyDocumentWhereInput; guard?: (tx: Prisma.TransactionClient) => Promise<void> },
) {
  const { propertyId, documentId, document, where } = input;
  if (!isPropertyDocumentReconciliationEnabled())
    return NextResponse.json({ error: "Private file uploads are unavailable until storage cleanup is enabled." }, { status: 503, headers: documentHeaders });
  if (document.state !== "pending")
    return NextResponse.json({ error: "This document cannot be uploaded again." }, { status: 409, headers: documentHeaders });
  if (request.headers.get("content-type") !== document.contentType)
    return NextResponse.json({ error: "The file type does not match the document." }, { status: 400, headers: documentHeaders });
  const bytes = await readBoundedFile(request, MAX_PROPERTY_DOCUMENT_BYTES);
  if (!bytes) return NextResponse.json({ error: "Choose a non-empty file up to 5 MB." }, { status: 400, headers: documentHeaders });
  try {
    if (document.contentType === "application/pdf") {
      if (bytes.length < 8 || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error("INVALID_PDF_HEADER");
    } else {
      await validateOriginalPhoto(bytes, MAX_PROPERTY_DOCUMENT_BYTES, document.contentType);
    }
  } catch (error) {
    console.error("[PROPERTY DOCUMENTS] File validation failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "The file could not be validated." }, { status: 400, headers: documentHeaders });
  }
  await prisma.$transaction(async (tx) => {
    if (input.guard) await input.guard(tx);
    await tx.homeownerPropertyDocumentObject.create({
      data: { documentId, propertyId, nextCheckAt: new Date(Date.now() + PROPERTY_DOCUMENT_UPLOAD_GRACE_MS) },
    });
    const claimed = await tx.homeownerPropertyDocument.updateMany({
      where: { ...where, state: "pending" }, data: { state: "uploading" },
    });
    if (claimed.count !== 1) throw new DocumentConflict();
  });
  await uploadHomeownerDocument(bytes, propertyId, documentId, document.contentType);
  await prisma.$transaction(async (tx) => {
    if (input.guard) await input.guard(tx);
    const object = await tx.homeownerPropertyDocumentObject.updateMany({
      where: { documentId, propertyId, state: "pending" },
      data: { state: "attached", nextCheckAt: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });
    if (object.count !== 1) throw new DocumentConflict();
    const saved = await tx.homeownerPropertyDocument.updateMany({
      where: { ...where, state: "uploading" }, data: { state: "active" },
    });
    if (saved.count !== 1) throw new DocumentConflict();
  });
  return NextResponse.json({ success: true }, { headers: documentHeaders });
}
