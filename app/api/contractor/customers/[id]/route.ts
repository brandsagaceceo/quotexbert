import { NextResponse } from "next/server";
import { parseCustomerInput } from "@/lib/contractor-crm/policy";
import { getCrmContractor, readCrmBody } from "@/lib/contractor-crm/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    const { id } = await params;
    if (!id || id.length > 200) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    let body: unknown;
    try { body = await readCrmBody(request); } catch { return NextResponse.json({ error: "Invalid customer details." }, { status: 400 }); }
    const parsed = parseCustomerInput(body);
    if (!parsed) return NextResponse.json({ error: "Check the customer details." }, { status: 400 });
    const result = await prisma.contractorCustomer.updateMany({
      where: { id, contractorId: actor.contractorId },
      data: parsed,
    });
    if (result.count !== 1) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[CONTRACTOR CRM] Failed to update customer", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to update the private customer." }, { status: 500 });
  }
}
