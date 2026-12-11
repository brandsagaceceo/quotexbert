import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import {
  isAiCreditReconciliationEnabled,
  reconcileAiCreditReservations,
} from "@/lib/contractor-ai-credit-reconciliation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const error = authorizeCron(request);
  if (error) return error;
  if (!isAiCreditReconciliationEnabled()) {
    return NextResponse.json({ error: "AI credit reconciliation is disabled." }, { status: 503 });
  }
  try {
    const result = await reconcileAiCreditReservations();
    return NextResponse.json({ success: result.failed === 0 && !result.universalSkipped, ...result }, {
      status: result.failed || result.universalSkipped ? 207 : 200,
    });
  } catch (cause) {
    console.error("[AI CREDIT RECONCILIATION] Run failed", {
      errorType: cause instanceof Error ? cause.name : "UnknownError",
    });
    return NextResponse.json({ error: "AI credit reconciliation failed." }, { status: 500 });
  }
}
