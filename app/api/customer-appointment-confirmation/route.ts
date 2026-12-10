import { NextResponse } from "next/server";
import { areCustomerConfirmationLinksEnabled, readCustomerConfirmationToken } from "@/lib/job-appointments/customer-confirmation";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function readBody(request: Request): Promise<unknown> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "") || !request.body) throw new Error("INVALID_BODY");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 4096) { await reader.cancel(); throw new Error("BODY_TOO_LARGE"); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}
const invalid = () => NextResponse.json({ error: "This confirmation link is invalid, expired or no longer current." }, { status: 410 });

export async function POST(request: Request) {
  if (!areCustomerConfirmationLinksEnabled()) return NextResponse.json({ error: "Customer confirmation is unavailable." }, { status: 503 });
  let body: unknown;
  try { body = await readBody(request); } catch { return NextResponse.json({ error: "Invalid confirmation request." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid confirmation request." }, { status: 400 });
  const input = body as Record<string, unknown>;
  if (input.action !== "preview" && input.action !== "confirm") return NextResponse.json({ error: "Invalid confirmation request." }, { status: 400 });
  const token = readCustomerConfirmationToken(input.token);
  if (!token) return invalid();
  try {
    const now = new Date();
    const appointment = await prisma.contractorCustomerAppointment.findFirst({
      where: {
        id: token.appointmentId, confirmationRevision: token.revision, status: "requested", startsAt: { gt: now },
        contractor: { role: "contractor", isActive: true },
      },
      select: { id: true, contractorId: true, startsAt: true, durationMinutes: true, officeType: true, customer: { select: { contractorId: true } } },
    });
    if (!appointment || appointment.customer.contractorId !== appointment.contractorId) return invalid();
    if (input.action === "confirm") {
      if (token.expiresAt <= Date.now()) return invalid();
      const updated = await prisma.$transaction(async (tx) => {
        const result = await tx.contractorCustomerAppointment.updateMany({
          where: {
            id: appointment.id, contractorId: appointment.contractorId, confirmationRevision: token.revision,
            status: "requested", startsAt: { gt: new Date() },
            customer: { contractorId: appointment.contractorId }, contractor: { role: "contractor", isActive: true },
          },
          data: { status: "confirmed", confirmationRevision: { increment: 1 } },
        });
        if (result.count === 1 && process.env.CONTRACTOR_CUSTOMER_CONFIRMATION_NOTIFICATIONS_ENABLED === "true") {
          await tx.notification.create({
            data: {
              userId: appointment.contractorId, type: "customer_appointment_confirmed", title: "Customer appointment confirmed",
              message: "A private customer appointment was confirmed. Open your calendar to review it.",
              relatedId: appointment.id, relatedType: "contractor_customer_appointment", read: false,
            },
          });
        }
        return result;
      });
      if (updated.count !== 1) return invalid();
      return NextResponse.json({ confirmed: true }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ appointment: {
      startsAt: appointment.startsAt, durationMinutes: appointment.durationMinutes, officeType: appointment.officeType,
    } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[APPOINTMENT CONFIRMATION] Failed to process", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to process the confirmation. Contact the contractor separately." }, { status: 500 });
  }
}
