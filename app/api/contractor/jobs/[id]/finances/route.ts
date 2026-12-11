import { NextResponse } from "next/server";
import { areContractorReceiptsEnabled, parseFinancialEntry } from "@/lib/contractor-finances/policy";
import { loadFinancialEntries } from "@/lib/contractor-finances/entries";
import { isReceiptRemovalEnabled } from "@/lib/contractor-finances/receipts";
import { isReceiptAiEnabled, isReceiptAiRecoveryEnabled } from "@/lib/contractor-finances/receipt-ai";
import { getFinancialJob, readFinancialBody } from "@/lib/contractor-finances/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await getFinancialJob(id);
    if ("response" in actor) return actor.response;
    const where = { contractorId: actor.contractorId, jobId: actor.job.id };
    const [financials, quotes] = await Promise.all([
      loadFinancialEntries(where),
      prisma.quote.findMany({
        where: {
          jobId: actor.job.id, contractorId: actor.contractorId,
          conversation: { jobId: actor.job.id, contractorId: actor.contractorId },
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 11,
        select: { id: true, title: true, status: true, version: true, totalCost: true },
      }),
    ]);
    if (quotes.some((quote) => !Number.isFinite(quote.totalCost) || quote.totalCost < 0 ||
      !Number.isSafeInteger(Math.round(quote.totalCost * 100)))) {
      throw new Error("INVALID_QUOTE_AMOUNT");
    }
    return NextResponse.json({
      job: actor.job, ...financials, receiptUploadsEnabled: areContractorReceiptsEnabled(),
      receiptRemovalEnabled: areContractorReceiptsEnabled() && isReceiptRemovalEnabled(),
      receiptAiEnabled: areContractorReceiptsEnabled() && isReceiptAiEnabled(),
      receiptAiRecoveryEnabled: areContractorReceiptsEnabled() && isReceiptAiRecoveryEnabled(),
      quotes: quotes.slice(0, 10), hasMoreQuotes: quotes.length > 10,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[CONTRACTOR FINANCES] Failed to load", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load job finances." }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await getFinancialJob(id);
    if ("response" in actor) return actor.response;
    let body: unknown;
    try { body = await readFinancialBody(request); } catch { return NextResponse.json({ error: "Invalid entry." }, { status: 400 }); }
    const input = parseFinancialEntry(body);
    if (!input) return NextResponse.json({ error: "Check the category, amount, description and date." }, { status: 400 });
    const entry = await prisma.contractorJobFinancialEntry.create({
      data: { ...input, contractorId: actor.contractorId, jobId: actor.job.id }, select: { id: true },
    });
    return NextResponse.json(entry, { status: 201 });
  } catch (error) {
    console.error("[CONTRACTOR FINANCES] Failed to create entry", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to save the entry." }, { status: 500 });
  }
}
