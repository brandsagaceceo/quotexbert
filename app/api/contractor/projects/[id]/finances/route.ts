import { NextResponse } from "next/server";
import { loadFinancialEntries } from "@/lib/contractor-finances/entries";
import { isReceiptRemovalEnabled } from "@/lib/contractor-finances/receipts";
import { isReceiptAiEnabled, isReceiptAiRecoveryEnabled } from "@/lib/contractor-finances/receipt-ai";
import { parseFinancialEntry } from "@/lib/contractor-finances/policy";
import { arePrivateProjectReceiptsEnabled, getFinancialProject, readFinancialBody } from "@/lib/contractor-finances/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await getFinancialProject(id);
    if ("response" in actor) return actor.response;
    const financials = await loadFinancialEntries({ contractorId: actor.contractorId, savedProjectId: actor.project.id });
    return NextResponse.json({
      job: { id: actor.project.id, title: actor.project.title }, ...financials,
      quotedValueCents: actor.project.contractorQuotedValueCents,
      quotes: [], hasMoreQuotes: false, receiptUploadsEnabled: arePrivateProjectReceiptsEnabled(),
      receiptRemovalEnabled: arePrivateProjectReceiptsEnabled() && isReceiptRemovalEnabled(),
      receiptAiEnabled: arePrivateProjectReceiptsEnabled() && isReceiptAiEnabled(),
      receiptAiRecoveryEnabled: arePrivateProjectReceiptsEnabled() && isReceiptAiRecoveryEnabled(),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[PRIVATE PROJECT FINANCES] Failed to load", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load private project finances." }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await getFinancialProject(id);
    if ("response" in actor) return actor.response;
    let body: unknown;
    try { body = await readFinancialBody(request); } catch { return NextResponse.json({ error: "Invalid entry." }, { status: 400 }); }
    const input = parseFinancialEntry(body);
    if (!input) return NextResponse.json({ error: "Check the category, amount, description and date." }, { status: 400 });
    const entry = await prisma.contractorJobFinancialEntry.create({
      data: { ...input, contractorId: actor.contractorId, savedProjectId: actor.project.id }, select: { id: true },
    });
    return NextResponse.json(entry, { status: 201 });
  } catch (error) {
    console.error("[PRIVATE PROJECT FINANCES] Failed to create entry", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to save the entry." }, { status: 500 });
  }
}
