import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCrmContractor, readCrmBody } from "@/lib/contractor-crm/server";
import { areContractorCustomerAppointmentsEnabled } from "@/lib/job-appointments/flags";
import { hasCalendarConflict } from "@/lib/job-appointments/conflicts";
import { parseAppointmentInput } from "@/lib/job-appointments/policy";
import { isCustomerConfirmationRevisionReady } from "@/lib/job-appointments/customer-confirmation";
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
    if (action !== "confirm" && action !== "cancel" && action !== "reschedule") return NextResponse.json({ error: "Choose confirm, cancel or reschedule." }, { status: 400 });
    const where = {
      id: appointmentId, contractorId: actor.contractorId,
      customer: { contractorId: actor.contractorId },
    };
    if (action === "reschedule") {
      const parsed = parseAppointmentInput(body);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      const result = await prisma.$transaction(async (tx) => {
        const appointment = await tx.contractorCustomerAppointment.findFirst({ where, select: { status: true } });
        if (!appointment) return 404;
        if (appointment.status !== "requested" && appointment.status !== "confirmed") return 409;
        if (await hasCalendarConflict(tx, parsed.value, actor.contractorId, { excludeCustomerAppointmentId: appointmentId })) return 409;
        const updated = await tx.contractorCustomerAppointment.updateMany({
          where: { ...where, status: appointment.status },
          data: { startsAt: parsed.value.startsAt, durationMinutes: parsed.value.durationMinutes, timeZone: parsed.value.timeZone, status: "requested",
            ...(isCustomerConfirmationRevisionReady() ? { confirmationRevision: { increment: 1 } } : {}) },
        });
        return updated.count === 1 ? 200 : 409;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (result === 404) return NextResponse.json({ error: "Appointment not found." }, { status: 404 });
      if (result === 409) return NextResponse.json({ error: "The appointment changed or this time conflicts with another appointment. Reload and try again." }, { status: 409 });
      return NextResponse.json({ success: true, status: "requested" });
    }
    const appointment = await prisma.contractorCustomerAppointment.findFirst({ where, select: { status: true } });
    if (!appointment) return NextResponse.json({ error: "Appointment not found." }, { status: 404 });
    if (appointment.status !== "requested" && !(action === "cancel" && appointment.status === "confirmed")) {
      return NextResponse.json({ error: "This appointment can no longer be changed." }, { status: 409 });
    }
    const status = action === "confirm" ? "confirmed" : "cancelled";
    const updated = await prisma.contractorCustomerAppointment.updateMany({ where: { ...where, status: appointment.status },
      data: { status, ...(isCustomerConfirmationRevisionReady() ? { confirmationRevision: { increment: 1 } } : {}) } });
    if (updated.count !== 1) return NextResponse.json({ error: "The appointment changed. Reload and try again." }, { status: 409 });
    return NextResponse.json({ success: true, status });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
      return NextResponse.json({ error: "The calendar changed. Please try again." }, { status: 409 });
    }
    console.error("[CONTRACTOR APPOINTMENTS] Failed to update", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to update the appointment." }, { status: 500 });
  }
}
