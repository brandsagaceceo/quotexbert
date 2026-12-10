import { NextResponse } from "next/server";
import { areCustomerNotesEnabled } from "@/lib/contractor-crm/customer-notes";
import { getCrmContractor } from "@/lib/contractor-crm/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; noteId: string }> }) {
  if (!areCustomerNotesEnabled()) return NextResponse.json({ error: "Customer note history is not enabled." }, { status: 503 });
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    const { id, noteId } = await params;
    const deleted = await prisma.contractorCustomerNote.deleteMany({
      where: { id: noteId, customerId: id, customer: { contractorId: actor.contractorId } },
    });
    if (deleted.count !== 1) return NextResponse.json({ error: "Customer note not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[CONTRACTOR CRM NOTES] Failed to delete", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to delete the customer note." }, { status: 500 });
  }
}
