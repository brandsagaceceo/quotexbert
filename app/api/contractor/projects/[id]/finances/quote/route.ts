import { NextResponse } from "next/server";
import { getFinancialProject, readFinancialBody } from "@/lib/contractor-finances/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await getFinancialProject(id);
    if ("response" in actor) return actor.response;
    let body: unknown;
    try { body = await readFinancialBody(request); } catch { return NextResponse.json({ error: "Invalid quoted value." }, { status: 400 }); }
    if (!body || typeof body !== "object" || Array.isArray(body) || !("quotedValueCents" in body)) {
      return NextResponse.json({ error: "Enter a valid quoted value." }, { status: 400 });
    }
    const value = body.quotedValueCents;
    if (value !== null && (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 1_000_000_000)) {
      return NextResponse.json({ error: "Enter a valid quoted value." }, { status: 400 });
    }
    const updated = await prisma.savedProject.updateMany({
      where: { id: actor.project.id, homeownerId: null, privateCustomer: { contractorId: actor.contractorId } },
      data: { contractorQuotedValueCents: value },
    });
    if (updated.count !== 1) return NextResponse.json({ error: "Private project not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PRIVATE PROJECT FINANCES] Failed to save quoted value", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to save the quoted value. Reload before retrying." }, { status: 500 });
  }
}
