import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { areContractorReceiptsEnabled } from "@/lib/contractor-finances/policy";
import { arePrivateProjectReceiptsEnabled, getFinancialJob, getFinancialProject } from "@/lib/contractor-finances/server";
import { isReceiptReconciliationEnabled } from "@/lib/contractor-finances/receipt-reconciliation";
import { validateOriginalPhoto } from "@/lib/image-optimization";
import { prisma } from "@/lib/prisma";
import { createContractorReceiptPath, getContractorReceipt, uploadContractorReceipt } from "@/lib/upload";

export type ReceiptSubject = "job" | "project";
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function isReceiptRemovalEnabled(): boolean {
  return process.env.CONTRACTOR_RECEIPT_REMOVAL_ENABLED === "true" && isReceiptReconciliationEnabled();
}

export async function getReceiptScope(subject: ReceiptSubject, id: string): Promise<
  { response: NextResponse } | { contractorId: string; where: Prisma.ContractorJobFinancialEntryWhereInput }
> {
  if (subject === "project") {
    if (!arePrivateProjectReceiptsEnabled()) return { response: NextResponse.json({ error: "Private project receipt photos are not enabled." }, { status: 503 }) };
    const actor = await getFinancialProject(id);
    if ("response" in actor) return actor;
    return { contractorId: actor.contractorId, where: {
      savedProjectId: actor.project.id, contractorId: actor.contractorId,
      savedProject: { homeownerId: null, privateCustomer: { contractorId: actor.contractorId } },
    } };
  }
  if (!areContractorReceiptsEnabled()) return { response: NextResponse.json({ error: "Receipt photos are not enabled." }, { status: 503 }) };
  const actor = await getFinancialJob(id);
  if ("response" in actor && actor.response) return { response: actor.response };
  return { contractorId: actor.contractorId, where: {
    jobId: actor.job.id, contractorId: actor.contractorId,
    job: { isSeeded: false, OR: [{ acceptedById: actor.contractorId }, { acceptedById: null, contractorId: actor.contractorId }] },
  } };
}

async function readImage(request: Request): Promise<Buffer | null> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > MAX_BYTES)) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return length ? Buffer.concat(chunks, length) : null;
}

export async function getReceipt(subject: ReceiptSubject, id: string, entryId: string) {
  try {
    const actor = await getReceiptScope(subject, id);
    if ("response" in actor) return actor.response;
    const entry = await prisma.contractorJobFinancialEntry.findFirst({
      where: { ...actor.where, id: entryId, basis: "actual", category: { not: "revenue" } },
      select: { receiptPath: true },
    });
    if (!entry?.receiptPath) return NextResponse.json({ error: "Receipt not found." }, { status: 404 });
    const image = await getContractorReceipt(entry.receiptPath, actor.contractorId, entryId);
    if (!image?.stream) return NextResponse.json({ error: "Receipt not found." }, { status: 404 });
    if (!TYPES.includes(image.blob.contentType)) throw new Error("INVALID_STORED_RECEIPT_TYPE");
    return new NextResponse(image.stream, { headers: {
      "Content-Type": image.blob.contentType, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
    } });
  } catch (error) {
    console.error("[CONTRACTOR RECEIPT] Failed to load", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load receipt." }, { status: 500 });
  }
}

export async function postReceipt(subject: ReceiptSubject, id: string, entryId: string, request: Request) {
  try {
    const actor = await getReceiptScope(subject, id);
    if ("response" in actor) return actor.response;
    const entry = await prisma.contractorJobFinancialEntry.findFirst({
      where: { ...actor.where, id: entryId, basis: "actual", category: { not: "revenue" } },
      select: { receiptPath: true },
    });
    if (!entry) return NextResponse.json({ error: "Expense not found." }, { status: 404 });
    if (entry.receiptPath) return NextResponse.json({ error: "This expense already has a receipt." }, { status: 409 });
    const contentType = request.headers.get("content-type") || "";
    if (!TYPES.includes(contentType)) return NextResponse.json({ error: "Choose a JPEG, PNG or WebP photo." }, { status: 400 });
    const bytes = await readImage(request);
    if (!bytes) return NextResponse.json({ error: "Choose a non-empty photo up to 5 MB." }, { status: 400 });
    try { await validateOriginalPhoto(bytes, MAX_BYTES, contentType); }
    catch (error) {
      console.error("[CONTRACTOR RECEIPT] Invalid image", { errorType: error instanceof Error ? error.name : "UnknownError" });
      return NextResponse.json({ error: "The receipt image could not be validated." }, { status: 400 });
    }

    const pathname = createContractorReceiptPath(actor.contractorId, entryId, contentType);
    await prisma.contractorReceiptObject.create({
      data: { pathname, contractorId: actor.contractorId, entryId, nextCheckAt: new Date(Date.now() + HOUR_MS) },
    });
    await uploadContractorReceipt(bytes, actor.contractorId, entryId, contentType, pathname);
    let attached: boolean;
    try {
      attached = await prisma.$transaction(async (tx) => {
        const objects = await tx.$queryRaw<Array<{ state: string }>>`
          SELECT "state" FROM "contractor_receipt_objects" WHERE "pathname" = ${pathname} FOR UPDATE
        `;
        if (objects[0]?.state !== "pending") return false;
        const updated = await tx.contractorJobFinancialEntry.updateMany({
          where: {
            ...actor.where, id: entryId, receiptPath: null,
            basis: "actual", category: { not: "revenue" },
          },
          data: { receiptPath: pathname },
        });
        await tx.contractorReceiptObject.update({
          where: { pathname },
          data: { state: updated.count === 1 ? "attached" : "deleting", nextCheckAt: new Date(Date.now() + (updated.count === 1 ? DAY_MS : 0)) },
        });
        return updated.count === 1;
      });
    } catch (error) {
      console.error("[CONTRACTOR RECEIPT] Write outcome uncertain; storage reconciliation required", { errorType: error instanceof Error ? error.name : "UnknownError" });
      return NextResponse.json({ error: "Receipt save could not be confirmed. Reload before retrying." }, { status: 500 });
    }
    if (!attached) {
      return NextResponse.json({ error: "The expense changed or already has a receipt. Reload before retrying." }, { status: 409 });
    }
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("[CONTRACTOR RECEIPT] Failed to save", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to save receipt." }, { status: 500 });
  }
}

export async function removeReceipt(subject: ReceiptSubject, id: string, entryId: string) {
  try {
    if (!isReceiptRemovalEnabled()) return NextResponse.json({ error: "Receipt removal is not enabled." }, { status: 503 });
    const actor = await getReceiptScope(subject, id);
    if ("response" in actor) return actor.response;
    const entry = await prisma.contractorJobFinancialEntry.findFirst({
      where: { ...actor.where, id: entryId, basis: "actual", category: { not: "revenue" } },
      select: { receiptPath: true },
    });
    if (!entry?.receiptPath) return NextResponse.json({ error: "Receipt not found." }, { status: 404 });
    const pathname = entry.receiptPath;
    const removed = await prisma.$transaction(async (tx) => {
      const objects = await tx.$queryRaw<Array<{ state: string; contractorId: string; entryId: string }>>`
        SELECT "state", "contractorId", "entryId" FROM "contractor_receipt_objects" WHERE "pathname" = ${pathname} FOR UPDATE
      `;
      const object = objects[0];
      if (!object || object.state !== "attached" || object.contractorId !== actor.contractorId || object.entryId !== entryId) return false;
      const updated = await tx.contractorJobFinancialEntry.updateMany({
        where: { ...actor.where, id: entryId, receiptPath: pathname, basis: "actual", category: { not: "revenue" } },
        data: { receiptPath: null },
      });
      if (updated.count !== 1) return false;
      await tx.contractorReceiptObject.update({
        where: { pathname }, data: { state: "deleting", nextCheckAt: new Date() },
      });
      return true;
    });
    if (!removed) return NextResponse.json({ error: "The receipt changed or is not registered for removal. Reload or contact support." }, { status: 409 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[CONTRACTOR RECEIPT] Removal outcome uncertain", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Receipt removal could not be confirmed. Reload before retrying." }, { status: 500 });
  }
}
