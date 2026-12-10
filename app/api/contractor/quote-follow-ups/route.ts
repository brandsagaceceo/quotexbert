import { NextResponse } from "next/server";
import { getCrmContractor } from "@/lib/contractor-crm/server";
import { areQuoteFollowUpsEnabled, areQuoteFollowUpRemindersEnabled } from "@/lib/contractor-crm/quote-follow-ups";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  if (!areQuoteFollowUpsEnabled()) return NextResponse.json({ error: "Quote follow-ups are not enabled." }, { status: 503 });
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    const followUps = await prisma.contractorQuoteFollowUp.findMany({
      where: {
        contractorId: actor.contractorId, dueAt: { lte: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
        quote: { contractorId: actor.contractorId, job: { isSeeded: false }, conversation: { contractorId: actor.contractorId } },
      },
      orderBy: [{ dueAt: "asc" }, { quoteId: "asc" }], take: 21,
      select: {
        quoteId: true, dueAt: true,
        quote: { select: { title: true, status: true, jobId: true, job: { select: { title: true } }, conversation: { select: { jobId: true } } } },
      },
    });
    if (followUps.some((item) => item.quote.jobId !== item.quote.conversation.jobId)) throw new Error("QUOTE_RELATIONSHIP_MISMATCH");
    return NextResponse.json({
      followUps: followUps.slice(0, 20).map(({ quote, ...item }) => ({ ...item, title: quote.title, jobTitle: quote.job.title, status: quote.status })),
      hasMore: followUps.length > 20,
      remindersEnabled: areQuoteFollowUpRemindersEnabled(),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[QUOTE FOLLOW-UP] Failed to load queue", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load quote follow-ups." }, { status: 500 });
  }
}
