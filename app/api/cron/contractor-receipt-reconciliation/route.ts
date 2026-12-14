import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { isReceiptReconciliationEnabled, reconcileContractorReceipts } from "@/lib/contractor-finances/receipt-reconciliation";
import { isPropertyDocumentReconciliationEnabled, reconcilePropertyDocuments } from "@/lib/homeowner-property-document-reconciliation";
import { isInspirationImageReconciliationEnabled } from "@/lib/inspiration/feature-flags";
import { reconcileInspirationImages } from "@/lib/inspiration/image-reconciliation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const error = authorizeCron(request);
  if (error) return error;
  const receiptsEnabled = isReceiptReconciliationEnabled();
  const documentsEnabled = isPropertyDocumentReconciliationEnabled();
  const inspirationEnabled = isInspirationImageReconciliationEnabled();
  if (!receiptsEnabled && !documentsEnabled && !inspirationEnabled) return NextResponse.json({ error: "Storage reconciliation is disabled." }, { status: 503 });
  try {
    const receipts = receiptsEnabled ? await reconcileContractorReceipts() : null;
    const documents = documentsEnabled ? await reconcilePropertyDocuments() : null;
    const inspiration = inspirationEnabled ? await reconcileInspirationImages() : null;
    const failed = (receipts?.failed || 0) + (documents?.failed || 0) + (inspiration?.failed || 0);
    return NextResponse.json({
      success: failed === 0,
      ...(receipts || {}),
      ...(documents ? { propertyDocuments: documents } : {}),
      ...(inspiration ? { inspirationImages: inspiration } : {}),
    }, { status: failed ? 207 : 200 });
  } catch (cause) {
    console.error("[PRIVATE STORAGE RECONCILIATION] Run failed", { errorType: cause instanceof Error ? cause.name : "UnknownError" });
    return NextResponse.json({ error: "Storage reconciliation failed." }, { status: 500 });
  }
}
