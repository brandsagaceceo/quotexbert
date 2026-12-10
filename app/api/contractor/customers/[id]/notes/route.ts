import { NextResponse } from "next/server";
import { areCustomerNotesEnabled } from "@/lib/contractor-crm/customer-notes";
import { getCrmContractor, readCrmBody } from "@/lib/contractor-crm/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  if (!areCustomerNotesEnabled()) return NextResponse.json({ error: "Customer note history is not enabled." }, { status: 503 });
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    const { id } = await params;
    const cursor = new URL(request.url).searchParams.get("cursor");
    if (cursor !== null && (!cursor || cursor.length > 200)) return NextResponse.json({ error: "Invalid note cursor." }, { status: 400 });
    const customer = await prisma.contractorCustomer.findFirst({ where: { id, contractorId: actor.contractorId }, select: { id: true } });
    if (!customer) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    if (cursor) {
      const existing = await prisma.contractorCustomerNote.findFirst({
        where: { id: cursor, customerId: id, customer: { contractorId: actor.contractorId } }, select: { id: true },
      });
      if (!existing) return NextResponse.json({ error: "Note history changed. Reload it to continue." }, { status: 409 });
    }
    const notes = await prisma.contractorCustomerNote.findMany({
      where: { customerId: id, customer: { contractorId: actor.contractorId } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 101,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, body: true, createdAt: true },
    });
    const visible = notes.slice(0, 100);
    return NextResponse.json({ notes: visible, nextCursor: notes.length > 100 ? visible[visible.length - 1]?.id ?? null : null }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[CONTRACTOR CRM NOTES] Failed to load", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load customer notes." }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: Context) {
  if (!areCustomerNotesEnabled()) return NextResponse.json({ error: "Customer note history is not enabled." }, { status: 503 });
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    const { id } = await params;
    let input: unknown;
    try { input = await readCrmBody(request); } catch { return NextResponse.json({ error: "Invalid note." }, { status: 400 }); }
    if (!input || typeof input !== "object" || !("body" in input) || typeof input.body !== "string" ||
      !input.body.trim() || input.body.length > 2000) {
      return NextResponse.json({ error: "Enter a note of up to 2,000 characters." }, { status: 400 });
    }
    const body = input.body.trim();
    const note = await prisma.$transaction(async (tx) => {
      const customers = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "contractor_customers"
        WHERE "id" = ${id} AND "contractorId" = ${actor.contractorId}
        FOR UPDATE
      `;
      const customer = customers[0];
      if (!customer) return null;
      return tx.contractorCustomerNote.create({ data: { customerId: customer.id, body }, select: { id: true } });
    });
    if (!note) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("[CONTRACTOR CRM NOTES] Failed to save", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to save the customer note." }, { status: 500 });
  }
}
