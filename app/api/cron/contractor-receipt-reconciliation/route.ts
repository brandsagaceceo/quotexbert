import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { isReceiptReconciliationEnabled, reconcileContractorReceipts } from "@/lib/contractor-finances/receipt-reconciliation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const error = authorizeCron(request);
  if (error) return error;
  if (!isReceiptReconciliationEnabled()) return NextResponse.json({ error: "Receipt reconciliation is disabled." }, { status: 503 });
  try {
    const result = await reconcileContractorReceipts();
    return NextResponse.json({ success: result.failed === 0, ...result }, { status: result.failed ? 207 : 200 });
  } catch (cause) {
    console.error("[CONTRACTOR RECEIPT RECONCILIATION] Run failed", { errorType: cause instanceof Error ? cause.name : "UnknownError" });
    return NextResponse.json({ error: "Receipt reconciliation failed." }, { status: 500 });
  }
}
