import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { areJobAppointmentsEnabled } from "@/lib/job-appointments/flags";
import {
  canRequestJobAppointment,
  getAppointmentParticipantRole,
  hasAppointmentConflict,
  parseAppointmentInput,
} from "@/lib/job-appointments/policy";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

async function getActor() {
  const authResult = await resolveAuthUser();
  if ("error" in authResult) {
    return { response: NextResponse.json({ error: authResult.error }, { status: authResult.status }) };
  }

  const actor = await prisma.user.findUnique({
    where: { id: authResult.user.dbUserId },
    select: { id: true, role: true, isActive: true },
  });
  if (!actor || !actor.isActive) {
    return { response: NextResponse.json({ error: "Active account required" }, { status: 403 }) };
  }
  return { actor };
}

async function getAuthorizedJob(jobId: string, userId: string, role: string | null) {
  const lead = await prisma.lead.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      title: true,
      status: true,
      homeownerId: true,
      contractorId: true,
      acceptedById: true,
      isSeeded: true,
    },
  });
  if (!lead || lead.isSeeded) {
    return { response: NextResponse.json({ error: "Job not found" }, { status: 404 }) };
  }
  const participantRole = getAppointmentParticipantRole(userId, role, lead);
  if (!participantRole) {
    return { response: NextResponse.json({ error: "You cannot access this job's appointments" }, { status: 404 }) };
  }
  const contractorId = lead.acceptedById ?? lead.contractorId;
  if (!contractorId) {
    return { response: NextResponse.json({ error: "This job has no assigned contractor" }, { status: 409 }) };
  }
  return { lead, participantRole };
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  if (!areJobAppointmentsEnabled()) {
    return NextResponse.json({ error: "Appointment scheduling is unavailable" }, { status: 404 });
  }

  try {
    const { id } = await params;
    const actorResult = await getActor();
    if ("response" in actorResult) return actorResult.response;
    const { actor } = actorResult;
    const jobResult = await getAuthorizedJob(id, actor.id, actor.role);
    if ("response" in jobResult) return jobResult.response;
    const { lead, participantRole } = jobResult;

    const appointments = await prisma.jobAppointment.findMany({
      where: { jobId: lead.id },
      orderBy: { startsAt: "asc" },
      select: {
        id: true,
        startsAt: true,
        timeZone: true,
        durationMinutes: true,
        status: true,
        note: true,
        requestedById: true,
      },
    });

    return NextResponse.json({
      jobTitle: lead.title,
      appointments: appointments.map(({ requestedById, ...appointment }) => ({
        ...appointment,
        requestedByMe: requestedById === actor.id,
        canRespond:
          appointment.status === "requested" &&
          requestedById !== actor.id &&
          canRequestJobAppointment(lead),
        canCancel:
          (appointment.status === "requested" || appointment.status === "confirmed") &&
          lead.status !== "completed" &&
          lead.status !== "closed",
      })),
      canRequest:
        canRequestJobAppointment(lead) &&
        (participantRole === "homeowner" || participantRole === "contractor"),
    });
  } catch (error) {
    console.error("Error loading job appointments:", error);
    return NextResponse.json({ error: "Failed to load appointments" }, { status: 500 });
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  if (!areJobAppointmentsEnabled()) {
    return NextResponse.json({ error: "Appointment scheduling is unavailable" }, { status: 404 });
  }

  try {
    const { id } = await params;
    const actorResult = await getActor();
    if ("response" in actorResult) return actorResult.response;
    const { actor } = actorResult;
    const jobResult = await getAuthorizedJob(id, actor.id, actor.role);
    if ("response" in jobResult) return jobResult.response;
    const { lead } = jobResult;
    if (!canRequestJobAppointment(lead)) {
      return NextResponse.json({ error: "Appointments are only available for assigned active jobs" }, { status: 409 });
    }

    const body = await request.json().catch(() => null);
    const parsed = parseAppointmentInput(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const created = await prisma.$transaction(
      async (tx) => {
        const currentLead = await tx.lead.findUnique({
          where: { id: lead.id },
          select: {
            id: true,
            title: true,
            status: true,
            homeownerId: true,
            contractorId: true,
            acceptedById: true,
            isSeeded: true,
          },
        });
        if (
          !currentLead ||
          currentLead.isSeeded ||
          !getAppointmentParticipantRole(actor.id, actor.role, currentLead) ||
          !canRequestJobAppointment(currentLead)
        ) {
          return null;
        }
        const currentContractorId = currentLead.acceptedById ?? currentLead.contractorId;
        if (!currentContractorId) return null;
        const recipientId =
          actor.id === currentLead.homeownerId ? currentContractorId : currentLead.homeownerId;
        const recipientRole = actor.id === currentLead.homeownerId ? "contractor" : "homeowner";
        const recipient = await tx.user.findUnique({
          where: { id: recipientId },
          select: { notifyJobInApp: true },
        });
        const rangeStart = new Date(parsed.value.startsAt.getTime() - 4 * 60 * 60 * 1000);
        const rangeEnd = new Date(
          parsed.value.startsAt.getTime() + parsed.value.durationMinutes * 60 * 1000,
        );
        const possibleConflicts = await tx.jobAppointment.findMany({
          where: {
            status: { in: ["requested", "confirmed"] },
            startsAt: { gte: rangeStart, lt: rangeEnd },
            OR: [{ homeownerId: currentLead.homeownerId }, { contractorId: currentContractorId }],
          },
          select: { startsAt: true, durationMinutes: true },
        });
        if (hasAppointmentConflict(parsed.value, possibleConflicts)) return null;
        const appointment = await tx.jobAppointment.create({
          data: {
            jobId: currentLead.id,
            homeownerId: currentLead.homeownerId,
            contractorId: currentContractorId,
            requestedById: actor.id,
            startsAt: parsed.value.startsAt,
            timeZone: parsed.value.timeZone,
            durationMinutes: parsed.value.durationMinutes,
            note: parsed.value.note,
          },
          select: { id: true, status: true },
        });
        if (recipient?.notifyJobInApp !== false) {
          await tx.notification.create({
            data: {
              userId: recipientId,
              type: "JOB_APPOINTMENT_REQUESTED",
              title: "New appointment request",
              message: `An appointment was requested for "${currentLead.title}".`,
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
        return appointment;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    if (!created) {
      return NextResponse.json({ error: "This time conflicts with another appointment" }, { status: 409 });
    }
    return NextResponse.json({ appointment: created }, { status: 201 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
      return NextResponse.json({ error: "The calendar changed. Please choose another time" }, { status: 409 });
    }
    console.error("Error requesting job appointment:", error);
    return NextResponse.json({ error: "Failed to request appointment" }, { status: 500 });
  }
}
