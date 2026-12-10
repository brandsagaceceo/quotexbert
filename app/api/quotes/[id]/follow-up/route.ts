import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { getCrmContractor, readCrmBody } from "@/lib/contractor-crm/server";
import { areQuoteFollowUpsEnabled, areQuoteFollowUpRemindersEnabled, parseQuoteFollowUp } from "@/lib/contractor-crm/quote-follow-ups";
import { ownsFollowUpQuote } from "@/lib/contractor-crm/quote-follow-up-server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const unavailable = () => NextResponse.json({ error: "Quote follow-ups are not enabled." }, { status: 503 });

export async function GET(_request: Request, { params }: Context) {
  if (!areQuoteFollowUpsEnabled()) return unavailable();
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    const { id } = await params;
    if (!await ownsFollowUpQuote(prisma, id, actor.contractorId)) return NextResponse.json({ error: "Quote not found." }, { status: 404 });
    const followUp = await prisma.contractorQuoteFollowUp.findUnique({
      where: { contractorId_quoteId: { contractorId: actor.contractorId, quoteId: id } },
      select: { dueAt: true, note: true },
    });
    return NextResponse.json({ followUp, remindersEnabled: areQuoteFollowUpRemindersEnabled() }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[QUOTE FOLLOW-UP] Failed to load", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load quote follow-up." }, { status: 500 });
  }
}

export async function PUT(request: Request, { params }: Context) {
  if (!areQuoteFollowUpsEnabled()) return unavailable();
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    const { id } = await params;
    let body: unknown;
    try { body = await readCrmBody(request); } catch { return NextResponse.json({ error: "Invalid follow-up details." }, { status: 400 }); }
    const input = parseQuoteFollowUp(body);
    if (!input) return NextResponse.json({ error: "Enter a valid follow-up date and note." }, { status: 400 });
    const saved = await prisma.$transaction(async (tx) => {
      if (!await ownsFollowUpQuote(tx, id, actor.contractorId)) return false;
      await tx.contractorQuoteFollowUp.upsert({
        where: { contractorId_quoteId: { contractorId: actor.contractorId, quoteId: id } },
        create: { contractorId: actor.contractorId, quoteId: id, ...input }, update: input,
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!saved) return NextResponse.json({ error: "Quote not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
      return NextResponse.json({ error: "The quote changed. Reload and try again." }, { status: 409 });
    }
    console.error("[QUOTE FOLLOW-UP] Failed to save", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to save quote follow-up." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  if (!areQuoteFollowUpsEnabled()) return unavailable();
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    const { id } = await params;
    const removed = await prisma.$transaction(async (tx) => {
      if (!await ownsFollowUpQuote(tx, id, actor.contractorId)) return false;
      await tx.contractorQuoteFollowUp.deleteMany({ where: { contractorId: actor.contractorId, quoteId: id } });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!removed) return NextResponse.json({ error: "Quote not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
      return NextResponse.json({ error: "The quote changed. Reload and try again." }, { status: 409 });
    }
    console.error("[QUOTE FOLLOW-UP] Failed to remove", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to remove quote follow-up." }, { status: 500 });
  }
}
