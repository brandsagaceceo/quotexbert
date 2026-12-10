import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { areContractorCustomerAppointmentsEnabled, areJobAppointmentsEnabled, arePrivateProjectAppointmentsEnabled } from "@/lib/job-appointments/flags";
import { parseAppointmentInput } from "@/lib/job-appointments/policy";
import { hasCalendarConflict } from "@/lib/job-appointments/conflicts";
import { areCustomerConfirmationLinksEnabled } from "@/lib/job-appointments/customer-confirmation";
import { getCrmContractor, readCrmBody } from "@/lib/contractor-crm/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type CalendarCursor = { at: Date; kind: "customer" | "job"; id: string };

function parseCalendarCursor(raw: string): CalendarCursor | null {
  if (raw.length > 500) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || !("at" in value) || typeof value.at !== "string" ||
      !("kind" in value) || (value.kind !== "customer" && value.kind !== "job") ||
      !("id" in value) || typeof value.id !== "string" || !value.id || value.id.length > 200) return null;
    const at = new Date(value.at);
    return Number.isFinite(at.getTime()) ? { at, kind: value.kind, id: value.id } : null;
  } catch {
    return null;
  }
}

function afterCursor(kind: CalendarCursor["kind"], cursor: CalendarCursor | null) {
  if (!cursor) return {};
  const sameTime = kind === cursor.kind
    ? [{ startsAt: cursor.at, id: { gt: cursor.id } }]
    : kind === "job" && cursor.kind === "customer" ? [{ startsAt: cursor.at }] : [];
  return { OR: [{ startsAt: { gt: cursor.at } }, ...sameTime] };
}

export async function GET(request?: Request) {
  if (!areJobAppointmentsEnabled()) {
    return NextResponse.json({ error: "Appointment scheduling is unavailable." }, { status: 503 });
  }
  try {
    const search = request ? new URL(request.url).searchParams : null;
    const from = search?.get("from") ?? null;
    const until = search?.get("until") ?? null;
    const rawCursor = search?.get("cursor") ?? null;
    const cursor = rawCursor === null ? null : parseCalendarCursor(rawCursor);
    if (rawCursor !== null && !cursor) return NextResponse.json({ error: "Invalid calendar cursor." }, { status: 400 });
    const now = new Date();
    const startsAt: Prisma.DateTimeFilter = { gte: now };
    if (from !== null || until !== null) {
      if (!from || !until) return NextResponse.json({ error: "Both calendar boundaries are required." }, { status: 400 });
      const start = new Date(from);
      const end = new Date(until);
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) ||
        end <= start || end.getTime() - start.getTime() > 32 * 24 * 60 * 60 * 1000) {
        return NextResponse.json({ error: "Invalid calendar range." }, { status: 400 });
      }
      startsAt.gte = start > now ? start : now;
      startsAt.lt = end;
    }
    const auth = await resolveAuthUser();
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
    const user = await prisma.user.findUnique({
      where: { id: auth.user.dbUserId },
      select: { id: true, role: true, isActive: true },
    });
    if (!user || user.role !== "contractor" || !user.isActive) {
      return NextResponse.json({ error: "An active contractor account is required." }, { status: 403 });
    }
    const appointments = await prisma.jobAppointment.findMany({
      where: {
        contractorId: user.id,
        startsAt,
        ...afterCursor("job", cursor),
        status: { in: ["requested", "confirmed"] },
        job: {
          isSeeded: false,
          OR: [{ acceptedById: user.id }, { acceptedById: null, contractorId: user.id }],
        },
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: 101,
      select: {
        id: true, startsAt: true, timeZone: true, durationMinutes: true, status: true,
        job: { select: { id: true, title: true } },
      },
    });
    const externalSchedulingEnabled = areContractorCustomerAppointmentsEnabled();
    const privateProjectAppointmentsEnabled = arePrivateProjectAppointmentsEnabled();
    const customerAppointments = externalSchedulingEnabled ? await prisma.contractorCustomerAppointment.findMany({
      where: {
        contractorId: user.id, customer: { contractorId: user.id },
        startsAt, ...afterCursor("customer", cursor), status: { in: ["requested", "confirmed"] },
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }], take: 101,
      select: {
        id: true, startsAt: true, timeZone: true, durationMinutes: true, status: true, note: true, officeType: true,
        customer: { select: { id: true, name: true } },
        ...(privateProjectAppointmentsEnabled ? { privateProject: { select: { id: true, title: true, privateCustomerId: true, homeownerId: true } } } : {}),
      },
    }) : [];
    const jobs = appointments.map((appointment) => ({ ...appointment, kind: "job" as const }));
    const customers = customerAppointments.map((appointment) => {
        if ("privateProject" in appointment && appointment.privateProject) {
          const project = appointment.privateProject;
          if (project.privateCustomerId !== appointment.customer.id || project.homeownerId !== null) throw new Error("INVALID_APPOINTMENT_PROJECT");
          return { ...appointment, privateProject: { id: project.id, title: project.title }, kind: "customer" as const };
        }
        return { ...appointment, kind: "customer" as const };
      });
    const combined: Array<(typeof jobs)[number] | (typeof customers)[number]> = [];
    let jobIndex = 0;
    let customerIndex = 0;
    while (combined.length < 101 && (jobIndex < jobs.length || customerIndex < customers.length)) {
      const job = jobs[jobIndex];
      const customer = customers[customerIndex];
      if (customer && (!job || customer.startsAt <= job.startsAt)) {
        combined.push(customer);
        customerIndex++;
      } else if (job) {
        combined.push(job);
        jobIndex++;
      }
    }
    const visible = combined.slice(0, 100);
    const last = visible[visible.length - 1];
    const nextCursor = combined.length > 100 && last
      ? JSON.stringify({ at: last.startsAt.toISOString(), kind: last.kind, id: last.id }) : null;
    return NextResponse.json({ appointments: visible, hasMore: combined.length > 100, nextCursor, externalSchedulingEnabled,
      confirmationLinksEnabled: areCustomerConfirmationLinksEnabled(), privateProjectAppointmentsEnabled }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[CONTRACTOR APPOINTMENTS] Failed to load", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load appointments." }, { status: 500 });
  }
}

  export async function POST(request: Request) {
    if (!areContractorCustomerAppointmentsEnabled()) {
      return NextResponse.json({ error: "Private customer scheduling is unavailable." }, { status: 503 });
    }
    try {
      const actor = await getCrmContractor();
      if ("response" in actor) return actor.response;
      let body: unknown;
      try { body = await readCrmBody(request); } catch { return NextResponse.json({ error: "Invalid appointment details." }, { status: 400 }); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid appointment details." }, { status: 400 });
      const input = body as Record<string, unknown>;
      const parsed = parseAppointmentInput(input);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      if (typeof input.customerId !== "string" || !input.customerId || input.customerId.length > 200 ||
        (input.officeType !== "site_visit" && input.officeType !== "project" && input.officeType !== "other")) {
        return NextResponse.json({ error: "Choose a customer and appointment type." }, { status: 400 });
      }
      const customerId = input.customerId;
      const officeType = input.officeType;
      const privateProjectId = input.privateProjectId;
      if (privateProjectId !== undefined && privateProjectId !== null &&
        (typeof privateProjectId !== "string" || !privateProjectId || privateProjectId.length > 200)) {
        return NextResponse.json({ error: "Choose a valid private project." }, { status: 400 });
      }
      if (privateProjectId && !arePrivateProjectAppointmentsEnabled()) {
        return NextResponse.json({ error: "Private project scheduling is unavailable." }, { status: 503 });
      }
      const created = await prisma.$transaction<
        { ok: false; error: string; status: 404 | 409 } | { ok: true; appointment: { id: string } }
      >(async (tx) => {
        const customer = await tx.contractorCustomer.findFirst({
          where: { id: customerId, contractorId: actor.contractorId }, select: { id: true },
        });
        if (!customer) return { ok: false, error: "Customer not found.", status: 404 };
        if (privateProjectId) {
          const project = await tx.savedProject.findFirst({
            where: { id: privateProjectId, homeownerId: null, privateCustomerId: customer.id, privateCustomer: { contractorId: actor.contractorId } },
            select: { id: true },
          });
          if (!project) return { ok: false, error: "Private project not found for this customer.", status: 404 };
        }
        if (await hasCalendarConflict(tx, parsed.value, actor.contractorId)) return { ok: false, error: "This time conflicts with another appointment.", status: 409 };
        const appointment = await tx.contractorCustomerAppointment.create({
          data: {
            customerId: customer.id, officeType, contractorId: actor.contractorId,
            ...(privateProjectId ? { privateProjectId } : {}),
            ...parsed.value,
          }, select: { id: true },
        });
        return { ok: true, appointment };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (!created.ok) return NextResponse.json({ error: created.error }, { status: created.status });
      return NextResponse.json({ appointment: created.appointment }, { status: 201 });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
        return NextResponse.json({ error: "The calendar changed. Please try again." }, { status: 409 });
      }
      console.error("[CONTRACTOR APPOINTMENTS] Failed to create", { errorType: error instanceof Error ? error.name : "UnknownError" });
      return NextResponse.json({ error: "Unable to save the appointment." }, { status: 500 });
    }
}
