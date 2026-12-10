import { NextResponse } from "next/server";
import { getCrmContractor, readCrmBody } from "@/lib/contractor-crm/server";
import { areContractorCustomerAppointmentsEnabled } from "@/lib/job-appointments/flags";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ appointmentId: string }> };

export async function PATCH(request: Request, { params }: Context) {
  if (!areContractorCustomerAppointmentsEnabled()) {
    return NextResponse.json({ error: "Private customer scheduling is unavailable." }, { status: 503 });
  }
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    const { appointmentId } = await params;
    let body: unknown;
    try { body = await readCrmBody(request); } catch { return NextResponse.json({ error: "Invalid appointment action." }, { status: 400 }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid appointment action." }, { status: 400 });
    const action = (body as Record<string, unknown>).action;
    if (action !== "confirm" && action !== "cancel") return NextResponse.json({ error: "Choose confirm or cancel." }, { status: 400 });
    const where = {
      id: appointmentId, contractorId: actor.contractorId,
      customer: { contractorId: actor.contractorId },
    };
    const appointment = await prisma.contractorCustomerAppointment.findFirst({ where, select: { status: true } });
    if (!appointment) return NextResponse.json({ error: "Appointment not found." }, { status: 404 });
    if (appointment.status !== "requested" && !(action === "cancel" && appointment.status === "confirmed")) {
      return NextResponse.json({ error: "This appointment can no longer be changed." }, { status: 409 });
    }
    const status = action === "confirm" ? "confirmed" : "cancelled";
    const updated = await prisma.contractorCustomerAppointment.updateMany({ where: { ...where, status: appointment.status }, data: { status } });
    if (updated.count !== 1) return NextResponse.json({ error: "The appointment changed. Reload and try again." }, { status: 409 });
    return NextResponse.json({ success: true, status });
  } catch (error) {
    console.error("[CONTRACTOR APPOINTMENTS] Failed to update", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to update the appointment." }, { status: 500 });
  }
}
