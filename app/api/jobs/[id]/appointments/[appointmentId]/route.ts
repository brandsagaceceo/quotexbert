import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { areJobAppointmentsEnabled } from "@/lib/job-appointments/flags";
import {
  canRequestJobAppointment,
  getAppointmentParticipantRole,
  hasAppointmentConflict,
} from "@/lib/job-appointments/policy";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string; appointmentId: string }> };

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  if (!areJobAppointmentsEnabled()) {
    return NextResponse.json({ error: "Appointment scheduling is unavailable" }, { status: 404 });
  }

  try {
    const { id: jobId, appointmentId } = await params;
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }
    const actor = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      select: { id: true, role: true, isActive: true },
    });
    if (!actor || !actor.isActive) {
      return NextResponse.json({ error: "Active account required" }, { status: 403 });
    }

    const [lead, appointment] = await Promise.all([
      prisma.lead.findUnique({
        where: { id: jobId },
        select: {
          id: true,
          status: true,
          homeownerId: true,
          contractorId: true,
          acceptedById: true,
          isSeeded: true,
        },
      }),
      prisma.jobAppointment.findUnique({ where: { id: appointmentId } }),
    ]);
    if (!lead || lead.isSeeded || !appointment || appointment.jobId !== jobId) {
      return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
    }
    const participantRole = getAppointmentParticipantRole(actor.id, actor.role, lead);
    if (!participantRole) {
      return NextResponse.json({ error: "You cannot manage this appointment" }, { status: 404 });
    }
    if (lead.status === "completed" || lead.status === "closed") {
      return NextResponse.json({ error: "Appointments cannot be changed for a closed job" }, { status: 409 });
    }

    const body = await request.json().catch(() => null);
    const action = body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>).action
      : null;
    if (action !== "confirm" && action !== "decline" && action !== "cancel") {
      return NextResponse.json({ error: "Choose confirm, decline, or cancel" }, { status: 400 });
    }

    let nextStatus: string;
    if (action === "cancel") {
      if (appointment.status !== "requested" && appointment.status !== "confirmed") {
        return NextResponse.json({ error: "This appointment can no longer be cancelled" }, { status: 409 });
      }
      nextStatus = "cancelled";
    } else {
      if (appointment.status !== "requested" || appointment.requestedById === actor.id) {
        return NextResponse.json({ error: "Only the other participant can respond to a request" }, { status: 409 });
      }
      if (action === "confirm" && lead.status !== "assigned" && lead.status !== "in_progress") {
        return NextResponse.json({ error: "Appointments can only be confirmed for active assigned jobs" }, { status: 409 });
      }
      nextStatus = action === "confirm" ? "confirmed" : "declined";
    }

    const updated = await prisma.$transaction(
      async (tx) => {
        const currentLead = await tx.lead.findUnique({
          where: { id: jobId },
          select: {
            id: true,
            title: true,
            homeownerId: true,
            contractorId: true,
            acceptedById: true,
            status: true,
            isSeeded: true,
          },
        });
        if (
          !currentLead ||
          currentLead.isSeeded ||
          !getAppointmentParticipantRole(actor.id, actor.role, currentLead) ||
          currentLead.status === "completed" ||
          currentLead.status === "closed" ||
          (action === "confirm" && !canRequestJobAppointment(currentLead))
        ) {
          return false;
        }

        if (action === "confirm") {
          const rangeStart = new Date(appointment.startsAt.getTime() - 4 * 60 * 60 * 1000);
          const rangeEnd = new Date(
            appointment.startsAt.getTime() + appointment.durationMinutes * 60 * 1000,
          );
          const possibleConflicts = await tx.jobAppointment.findMany({
            where: {
              id: { not: appointment.id },
              status: { in: ["requested", "confirmed"] },
              startsAt: { gte: rangeStart, lt: rangeEnd },
              OR: [{ homeownerId: appointment.homeownerId }, { contractorId: appointment.contractorId }],
            },
            select: { startsAt: true, durationMinutes: true },
          });
          if (hasAppointmentConflict(appointment, possibleConflicts)) return false;
        }

        const result = await tx.jobAppointment.updateMany({
          where: { id: appointment.id, status: appointment.status },
          data: { status: nextStatus },
        });
        if (result.count !== 1) return false;

        const recipientId =
          actor.id === appointment.homeownerId ? appointment.contractorId : appointment.homeownerId;
        const recipientRole = actor.id === appointment.homeownerId ? "contractor" : "homeowner";
        const recipient = await tx.user.findUnique({
          where: { id: recipientId },
          select: { notifyJobInApp: true },
        });
        if (recipient?.notifyJobInApp !== false) {
          const actionLabel =
            nextStatus === "confirmed" ? "confirmed" :
              nextStatus === "declined" ? "declined" : "cancelled";
          await tx.notification.create({
            data: {
              userId: recipientId,
              type: `JOB_APPOINTMENT_${nextStatus.toUpperCase()}`,
              title: `Appointment ${actionLabel}`,
              message: `The appointment for "${currentLead.title}" was ${actionLabel}.`,
              relatedId: currentLead.id,
              relatedType: "job",
              payload: {
                jobId: currentLead.id,
                appointmentId: appointment.id,
                jobTitle: currentLead.title,
                recipientRole,
              },
            },
          });
        }
        return true;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    if (!updated) {
      return NextResponse.json({ error: "The calendar changed or the time conflicts with another appointment" }, { status: 409 });
    }
    return NextResponse.json({ success: true, status: nextStatus });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
      return NextResponse.json({ error: "The calendar changed. Please try again" }, { status: 409 });
    }
    console.error("Error updating job appointment:", error);
    return NextResponse.json({ error: "Failed to update appointment" }, { status: 500 });
  }
}
