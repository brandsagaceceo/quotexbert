import { prisma } from "@/lib/prisma";
import { deleteContractorReceipt } from "@/lib/upload";

const DAY_MS = 24 * 60 * 60 * 1000;

export function isReceiptReconciliationEnabled(): boolean {
  return process.env.CONTRACTOR_RECEIPT_REGISTRY_DATABASE_READY === "true" &&
    process.env.CONTRACTOR_RECEIPT_RECONCILIATION_ENABLED === "true" &&
    (process.env.VERCEL_ENV === "production" ||
      (process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" && process.env.CONTRACTOR_RECEIPT_RECONCILIATION_PREVIEW_ENABLED === "true"));
}

export async function reconcileContractorReceipts(now = new Date()): Promise<{ checked: number; retained: number; deletionAttempts: number; failed: number; expiredAiResultsDeleted?: number }> {
  if (!isReceiptReconciliationEnabled()) throw new Error("RECEIPT_RECONCILIATION_DISABLED");
  const candidates = await prisma.contractorReceiptObject.findMany({
    where: { nextCheckAt: { lte: now } },
    orderBy: [{ nextCheckAt: "asc" }, { pathname: "asc" }], take: 100,
    select: { pathname: true },
  });
  const result: { checked: number; retained: number; deletionAttempts: number; failed: number; expiredAiResultsDeleted?: number } =
    { checked: 0, retained: 0, deletionAttempts: 0, failed: 0 };
  for (const candidate of candidates) {
    try {
      const decision = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ pathname: string; contractorId: string; entryId: string; state: string; nextCheckAt: Date }>>`
          SELECT "pathname", "contractorId", "entryId", "state", "nextCheckAt"
          FROM "contractor_receipt_objects" WHERE "pathname" = ${candidate.pathname} FOR UPDATE
        `;
        const object = rows[0];
        if (!object || object.nextCheckAt > now) return { action: "skip" as const };
        if (!["pending", "attached", "deleting"].includes(object.state)) throw new Error("INVALID_RECEIPT_OBJECT_STATE");
        const reference = await tx.contractorJobFinancialEntry.findFirst({
          where: { receiptPath: object.pathname }, select: { id: true },
        });
        await tx.contractorReceiptObject.update({
          where: { pathname: object.pathname },
          data: { state: reference ? object.state === "deleting" ? "deleting" : "attached" : "deleting", nextCheckAt: new Date(now.getTime() + DAY_MS) },
        });
        if (reference && object.state === "deleting") return { action: "inconsistent" as const };
        if (reference) return { action: "retain" as const };
        return { action: "delete" as const, ...object };
      });
      if (decision.action === "skip") continue;
      result.checked++;
      if (decision.action === "retain") { result.retained++; continue; }
      if (decision.action === "inconsistent") {
        result.failed++;
        console.error("[CONTRACTOR RECEIPT RECONCILIATION] Deleting object is still referenced");
        continue;
      }
      result.deletionAttempts++;
      await deleteContractorReceipt(decision.pathname, decision.contractorId, decision.entryId);
    } catch (error) {
      result.failed++;
      console.error("[CONTRACTOR RECEIPT RECONCILIATION] Check failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    }
  }
  if (process.env.CONTRACTOR_RECEIPT_AI_RESULT_DATABASE_READY === "true") {
    try {
      const expired = await prisma.contractorReceiptAiResult.findMany({
        where: { expiresAt: { lte: now } },
        orderBy: { expiresAt: "asc" }, take: 100,
        select: { contractorId: true, requestId: true },
      });
      const deleted = expired.length
        ? await prisma.contractorReceiptAiResult.deleteMany({
            where: { expiresAt: { lte: now }, OR: expired },
          })
        : { count: 0 };
      result.expiredAiResultsDeleted = deleted.count;
    } catch (error) {
      result.failed++;
      console.error("[CONTRACTOR RECEIPT RECONCILIATION] AI result cleanup failed", {
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
    }
  }
  return result;
}
