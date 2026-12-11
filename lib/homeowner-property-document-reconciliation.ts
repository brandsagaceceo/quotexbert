import { prisma } from "@/lib/prisma";
import { deleteHomeownerDocument } from "@/lib/upload";

export const PROPERTY_DOCUMENT_UPLOAD_GRACE_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

class ErasureConflict extends Error {}

export function isPropertyDocumentReconciliationEnabled(): boolean {
  return process.env.HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY === "true" &&
    process.env.HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_ENABLED === "true" &&
    (process.env.VERCEL_ENV === "production" ||
      (process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" &&
        process.env.HOMEOWNER_PROPERTY_DOCUMENT_RECONCILIATION_PREVIEW_ENABLED === "true"));
}

async function reconcileAccountErasures(now: Date): Promise<{ erasuresChecked: number; documentsRemoved: number; failed: number }> {
  const result = { erasuresChecked: 0, documentsRemoved: 0, failed: 0 };
  const candidates = await prisma.homeownerPropertyDocumentErasure.findMany({
    where: { nextCheckAt: { lte: now } },
    orderBy: [{ nextCheckAt: "asc" }, { principalId: "asc" }],
    take: 100, select: { principalId: true },
  });
  for (const candidate of candidates) {
    try {
      const claimed = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ nextCheckAt: Date }>>`
          SELECT "nextCheckAt" FROM "homeowner_property_document_erasures"
          WHERE "principalId" = ${candidate.principalId} FOR UPDATE
        `;
        if (!rows[0] || rows[0].nextCheckAt > now) return false;
        await tx.homeownerPropertyDocumentErasure.update({
          where: { principalId: candidate.principalId }, data: { nextCheckAt: new Date(now.getTime() + DAY_MS) },
        });
        return true;
      });
      if (!claimed) continue;
      result.erasuresChecked++;
      const owner = { OR: [{ id: candidate.principalId }, { clerkUserId: candidate.principalId }] };
      const documents = await prisma.homeownerPropertyDocument.findMany({
        where: { property: { homeowner: owner } }, orderBy: { id: "asc" },
        take: 100, select: { id: true, propertyId: true, state: true },
      });
      for (const document of documents) {
        try {
          await prisma.$transaction(async (tx) => {
            const registry = await tx.homeownerPropertyDocumentObject.updateMany({
              where: { documentId: document.id, propertyId: document.propertyId, state: { in: ["pending", "attached", "deleting"] } },
              data: { state: "deleting", nextCheckAt: now },
            });
            if (!registry.count && document.state !== "pending") {
              await tx.homeownerPropertyDocumentObject.create({
                data: { documentId: document.id, propertyId: document.propertyId, state: "deleting", nextCheckAt: now },
              });
            }
            const removed = await tx.homeownerPropertyDocument.deleteMany({
              where: {
                id: document.id, propertyId: document.propertyId, property: { homeowner: owner },
                ...(registry.count || document.state !== "pending" ? {} : { state: "pending" }),
              },
            });
            if (removed.count !== 1) throw new ErasureConflict();
          });
          result.documentsRemoved++;
        } catch (error) {
          result.failed++;
          console.error("[PROPERTY DOCUMENT ERASURE] Record cleanup failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
        }
      }
      if (documents.length === 100) await prisma.homeownerPropertyDocumentErasure.update({
        where: { principalId: candidate.principalId }, data: { nextCheckAt: new Date(now.getTime() + 60_000) },
      });
    } catch (error) {
      result.failed++;
      console.error("[PROPERTY DOCUMENT ERASURE] Account cleanup failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    }
  }
  return result;
}

export async function reconcilePropertyDocuments(now = new Date()): Promise<{
  checked: number; retained: number; deletionAttempts: number; erasuresChecked: number; documentsRemoved: number; failed: number;
}> {
  if (!isPropertyDocumentReconciliationEnabled()) throw new Error("PROPERTY_DOCUMENT_RECONCILIATION_DISABLED");
  const erasures = await reconcileAccountErasures(now);
  const candidates = await prisma.homeownerPropertyDocumentObject.findMany({
    where: { nextCheckAt: { lte: now } },
    orderBy: [{ nextCheckAt: "asc" }, { documentId: "asc" }],
    take: 100, select: { documentId: true },
  });
  const result = { checked: 0, retained: 0, deletionAttempts: 0, ...erasures };
  for (const candidate of candidates) {
    try {
      const decision = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ documentId: string; propertyId: string; state: string; nextCheckAt: Date }>>`
          SELECT "documentId", "propertyId", "state", "nextCheckAt"
          FROM "homeowner_property_document_objects" WHERE "documentId" = ${candidate.documentId} FOR UPDATE
        `;
        const object = rows[0];
        if (!object || object.nextCheckAt > now) return { action: "skip" as const };
        if (!["pending", "attached", "deleting"].includes(object.state)) throw new Error("INVALID_PROPERTY_DOCUMENT_OBJECT_STATE");
        const document = await tx.homeownerPropertyDocument.findFirst({
          where: { id: object.documentId, propertyId: object.propertyId }, select: { state: true },
        });
        if (document?.state === "active" && object.state === "deleting") {
          await tx.homeownerPropertyDocumentObject.update({
            where: { documentId: object.documentId }, data: { nextCheckAt: new Date(now.getTime() + DAY_MS) },
          });
          return { action: "inconsistent" as const };
        }
        if (document?.state === "active") {
          await tx.homeownerPropertyDocumentObject.update({
            where: { documentId: object.documentId }, data: { state: "attached", nextCheckAt: new Date(now.getTime() + DAY_MS) },
          });
          return { action: "retain" as const };
        }
        if (document && document.state !== "uploading" && document.state !== "deleting")
          throw new Error("INVALID_PROPERTY_DOCUMENT_REFERENCE_STATE");
        await tx.homeownerPropertyDocumentObject.update({
          where: { documentId: object.documentId }, data: { state: "deleting", nextCheckAt: new Date(now.getTime() + DAY_MS) },
        });
        if (document) await tx.homeownerPropertyDocument.deleteMany({
          where: { id: object.documentId, propertyId: object.propertyId, state: { in: ["uploading", "deleting"] } },
        });
        return { action: "delete" as const, propertyId: object.propertyId, documentId: object.documentId };
      });
      if (decision.action === "skip") continue;
      result.checked++;
      if (decision.action === "retain") { result.retained++; continue; }
      if (decision.action === "inconsistent") {
        result.failed++;
        console.error("[PROPERTY DOCUMENT RECONCILIATION] Deleting object is still referenced");
        continue;
      }
      result.deletionAttempts++;
      await deleteHomeownerDocument(decision.propertyId, decision.documentId);
    } catch (error) {
      result.failed++;
      console.error("[PROPERTY DOCUMENT RECONCILIATION] Check failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    }
  }
  return result;
}
