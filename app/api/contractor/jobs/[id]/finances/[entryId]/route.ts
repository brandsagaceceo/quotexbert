import { NextResponse } from "next/server";
import { parseFinancialEntry } from "@/lib/contractor-finances/policy";
import { getFinancialJob, readFinancialBody } from "@/lib/contractor-finances/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string; entryId: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id, entryId } = await params;
    const actor = await getFinancialJob(id);
    if ("response" in actor) return actor.response;
    let body: unknown;
    try { body = await readFinancialBody(request); } catch { return NextResponse.json({ error: "Invalid entry." }, { status: 400 }); }
    const input = parseFinancialEntry(body);
    if (!input) return NextResponse.json({ error: "Check the category, amount, description and date." }, { status: 400 });
    const result = await prisma.contractorJobFinancialEntry.updateMany({
      where: {
        id: entryId, jobId: actor.job.id, contractorId: actor.contractorId,
        ...(input.basis !== "actual" || input.category === "revenue" ? { receiptPath: null } : {}),
      }, data: input,
    });
    if (result.count !== 1) {
      const existing = await prisma.contractorJobFinancialEntry.findFirst({
        where: { id: entryId, jobId: actor.job.id, contractorId: actor.contractorId }, select: { receiptPath: true },
      });
      if (existing?.receiptPath) return NextResponse.json({ error: "An entry with a receipt must remain an actual expense." }, { status: 409 });
      return NextResponse.json({ error: "Entry not found." }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[CONTRACTOR FINANCES] Failed to update entry", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to update the entry." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  try {
    const { id, entryId } = await params;
    const actor = await getFinancialJob(id);
    if ("response" in actor) return actor.response;
    const where = {
      id: entryId, jobId: actor.job.id, contractorId: actor.contractorId,
      job: { isSeeded: false, OR: [{ acceptedById: actor.contractorId }, { acceptedById: null, contractorId: actor.contractorId }] },
    };
    const result = await prisma.contractorJobFinancialEntry.deleteMany({ where: { ...where, receiptPath: null } });
    if (result.count !== 1) {
      const existing = await prisma.contractorJobFinancialEntry.findFirst({ where, select: { receiptPath: true } });
      if (existing?.receiptPath) return NextResponse.json({ error: "Entries with receipt photos cannot be deleted yet." }, { status: 409 });
      return NextResponse.json({ error: "Entry not found." }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[CONTRACTOR FINANCES] Failed to delete entry", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to delete the entry. Reload before retrying." }, { status: 500 });
  }
}
