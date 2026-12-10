import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { areContractorFinanceQuoteSelectionsEnabled } from "@/lib/contractor-finances/policy";
import { getFinancialJob, readFinancialBody } from "@/lib/contractor-finances/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const unavailable = () => NextResponse.json({ error: "Saved planning quotes are unavailable." }, { status: 503 });

export async function GET(_request: Request, { params }: Context) {
  if (!areContractorFinanceQuoteSelectionsEnabled()) return unavailable();
  try {
    const { id } = await params;
    const actor = await getFinancialJob(id);
    if ("response" in actor) return actor.response;
    const selection = await prisma.contractorJobFinanceQuote.findUnique({
      where: { contractorId_jobId: { contractorId: actor.contractorId, jobId: id } },
      select: { quote: { select: {
        id: true, title: true, status: true, version: true, totalCost: true, jobId: true, contractorId: true,
        conversation: { select: { jobId: true, contractorId: true } },
      } } },
    });
    const quote = selection?.quote;
    if (quote && (quote.jobId !== id || quote.contractorId !== actor.contractorId ||
      quote.conversation.jobId !== id || quote.conversation.contractorId !== actor.contractorId ||
      !Number.isFinite(quote.totalCost) || quote.totalCost < 0 || !Number.isSafeInteger(Math.round(quote.totalCost * 100)))) {
      throw new Error("INVALID_PLANNING_QUOTE");
    }
    return NextResponse.json({ quote: quote ? {
      id: quote.id, title: quote.title, status: quote.status, version: quote.version, totalCost: quote.totalCost,
    } : null }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[CONTRACTOR FINANCE QUOTE] Failed to load", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load the planning quote." }, { status: 500 });
  }
}

export async function PUT(request: Request, { params }: Context) {
  if (!areContractorFinanceQuoteSelectionsEnabled()) return unavailable();
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return NextResponse.json({ error: "Invalid request." }, { status: 415 });
  try {
    const { id } = await params;
    const actor = await getFinancialJob(id);
    if ("response" in actor) return actor.response;
    let input: unknown;
    try { input = await readFinancialBody(request); } catch { return NextResponse.json({ error: "Invalid planning quote." }, { status: 400 }); }
    if (!input || typeof input !== "object" || Array.isArray(input)) return NextResponse.json({ error: "Invalid planning quote." }, { status: 400 });
    const quoteId = (input as Record<string, unknown>).quoteId;
    if (quoteId !== null && (typeof quoteId !== "string" || !quoteId || quoteId.length > 200)) {
      return NextResponse.json({ error: "Choose a valid planning quote." }, { status: 400 });
    }
    const result = await prisma.$transaction(async (tx) => {
      const job = await tx.lead.findFirst({
        where: { id, isSeeded: false, OR: [{ acceptedById: actor.contractorId }, { acceptedById: null, contractorId: actor.contractorId }] }, select: { id: true },
      });
      if (!job) return false;
      if (quoteId === null) {
        await tx.contractorJobFinanceQuote.deleteMany({ where: { contractorId: actor.contractorId, jobId: id } });
        return true;
      }
      const quote = await tx.quote.findFirst({
        where: { id: quoteId, jobId: id, contractorId: actor.contractorId, conversation: { jobId: id, contractorId: actor.contractorId } }, select: { id: true },
      });
      if (!quote) return false;
      await tx.contractorJobFinanceQuote.upsert({
        where: { contractorId_jobId: { contractorId: actor.contractorId, jobId: id } },
        create: { contractorId: actor.contractorId, jobId: id, quoteId: quote.id },
        update: { quoteId: quote.id },
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!result) return NextResponse.json({ error: "Job or quote not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2034" || error.code === "P2002")) {
      return NextResponse.json({ error: "The job or quote changed. Reload and try again." }, { status: 409 });
    }
    console.error("[CONTRACTOR FINANCE QUOTE] Failed to save", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to save the planning quote." }, { status: 500 });
  }
}
