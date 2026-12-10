import { NextResponse } from "next/server";
import { areContractorReceiptsEnabled, FINANCIAL_BASES, FINANCIAL_CATEGORIES, parseFinancialEntry } from "@/lib/contractor-finances/policy";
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
    const [entries, totals, quotes] = await Promise.all([
      prisma.contractorJobFinancialEntry.findMany({
        where, orderBy: [{ occurredOn: "desc" }, { id: "asc" }], take: 201,
        select: {
          id: true, basis: true, category: true, amountCents: true, description: true, occurredOn: true,
          merchant: true, subtotalCents: true, taxCents: true, receiptPath: true,
        },
      }),
      prisma.contractorJobFinancialEntry.groupBy({
        by: ["basis", "category"], where, _sum: { amountCents: true },
      }),
      prisma.quote.findMany({
        where: {
          jobId: actor.job.id, contractorId: actor.contractorId,
          conversation: { jobId: actor.job.id, contractorId: actor.contractorId },
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 11,
        select: { id: true, title: true, status: true, version: true, totalCost: true },
      }),
    ]);
    if (totals.some((item) => !FINANCIAL_BASES.some((basis) => basis === item.basis) ||
      !FINANCIAL_CATEGORIES.some((category) => category === item.category) ||
      (item.basis === "estimated" && item.category === "revenue"))) {
      throw new Error("UNKNOWN_FINANCIAL_CATEGORY");
    }
    if (quotes.some((quote) => !Number.isFinite(quote.totalCost) || quote.totalCost < 0 ||
      !Number.isSafeInteger(Math.round(quote.totalCost * 100)))) {
      throw new Error("INVALID_QUOTE_AMOUNT");
    }
    return NextResponse.json({
      job: actor.job, entries: entries.slice(0, 200).map(({ receiptPath, ...entry }) => ({ ...entry, hasReceipt: Boolean(receiptPath) })),
      hasMore: entries.length > 200, receiptUploadsEnabled: areContractorReceiptsEnabled(),
      totals: totals.map((item) => ({ basis: item.basis, category: item.category, amountCents: item._sum.amountCents })),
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
