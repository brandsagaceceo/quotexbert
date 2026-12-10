import { NextResponse } from "next/server";
import { areJobAppointmentsEnabled } from "@/lib/job-appointments/flags";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  if (!areJobAppointmentsEnabled()) {
    return NextResponse.json({ error: "Appointment scheduling is unavailable." }, { status: 503 });
  }
  try {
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
        startsAt: { gte: new Date() },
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
    return NextResponse.json({ appointments: appointments.slice(0, 100), hasMore: appointments.length > 100 }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[CONTRACTOR APPOINTMENTS] Failed to load", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load appointments." }, { status: 500 });
  }
}
