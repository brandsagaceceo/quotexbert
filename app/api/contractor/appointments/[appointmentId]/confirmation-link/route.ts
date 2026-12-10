import { NextResponse } from "next/server";
import { getCrmContractor } from "@/lib/contractor-crm/server";
import { areCustomerConfirmationLinksEnabled, createCustomerConfirmationToken } from "@/lib/job-appointments/customer-confirmation";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ appointmentId: string }> };

export async function POST(request: Request, { params }: Context) {
  if (!areCustomerConfirmationLinksEnabled()) return NextResponse.json({ error: "Customer confirmation links are unavailable." }, { status: 503 });
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return NextResponse.json({ error: "Invalid request." }, { status: 415 });
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    const { appointmentId } = await params;
    const appointment = await prisma.contractorCustomerAppointment.findFirst({
      where: {
        id: appointmentId, contractorId: actor.contractorId, customer: { contractorId: actor.contractorId },
        status: "requested", startsAt: { gt: new Date() },
      },
      select: { id: true, startsAt: true, confirmationRevision: true },
    });
    if (!appointment) return NextResponse.json({ error: "Unconfirmed appointment not found." }, { status: 404 });
    const token = createCustomerConfirmationToken(appointment.id, appointment.confirmationRevision, appointment.startsAt);
    return NextResponse.json({ token }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[APPOINTMENT CONFIRMATION] Failed to create link", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to create the confirmation link." }, { status: 500 });
  }
}
