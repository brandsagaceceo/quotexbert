export type AppointmentParticipantRole = "homeowner" | "contractor";

export interface AppointmentLead {
  homeownerId: string;
  contractorId: string | null;
  acceptedById: string | null;
  status: string;
}

export function getAppointmentParticipantRole(
  userId: string,
  role: string | null,
  lead: AppointmentLead,
): AppointmentParticipantRole | null {
  if (role === "homeowner" && lead.homeownerId === userId) return "homeowner";
  const assignedContractorId = lead.acceptedById ?? lead.contractorId;
  if (role === "contractor" && assignedContractorId === userId) return "contractor";
  return null;
}

export function canRequestJobAppointment(lead: AppointmentLead): boolean {
  return (
    Boolean(lead.acceptedById ?? lead.contractorId) &&
    (lead.status === "assigned" || lead.status === "in_progress")
  );
}

const ALLOWED_DURATIONS = new Set([30, 60, 90, 120, 180, 240]);
const MAX_APPOINTMENT_DAYS_AHEAD = 365;

export interface ParsedAppointmentInput {
  startsAt: Date;
  timeZone: string;
  durationMinutes: number;
  note: string | null;
}

export function parseAppointmentInput(
  value: unknown,
  now = new Date(),
): { ok: true; value: ParsedAppointmentInput } | { ok: false; error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "Appointment details are required" };
  }

  const input = value as Record<string, unknown>;
  if (
    typeof input.startsAt !== "string" ||
    !/(?:[zZ]|[+-]\d{2}:\d{2})$/.test(input.startsAt)
  ) {
    return { ok: false, error: "Choose a valid appointment date and time" };
  }

  const startsAt = new Date(input.startsAt);
  const latestStart = new Date(now.getTime() + MAX_APPOINTMENT_DAYS_AHEAD * 24 * 60 * 60 * 1000);
  if (
    Number.isNaN(startsAt.getTime()) ||
    startsAt <= now ||
    startsAt > latestStart
  ) {
    return { ok: false, error: "Appointments must be in the next 365 days" };
  }

  if (!Number.isInteger(input.durationMinutes) || !ALLOWED_DURATIONS.has(input.durationMinutes as number)) {
    return { ok: false, error: "Choose a supported appointment duration" };
  }

  const timeZone = input.timeZone === undefined ? "America/Toronto" : input.timeZone;
  if (typeof timeZone !== "string" || timeZone.length > 100) {
    return { ok: false, error: "Choose a valid time zone" };
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(startsAt);
  } catch {
    return { ok: false, error: "Choose a valid time zone" };
  }

  const note = input.note === undefined ? null : input.note;
  if (note !== null && (typeof note !== "string" || note.length > 1000)) {
    return { ok: false, error: "Appointment notes must be 1000 characters or fewer" };
  }

  return {
    ok: true,
    value: {
      startsAt,
      timeZone,
      durationMinutes: input.durationMinutes as number,
      note: typeof note === "string" && note.trim() ? note.trim() : null,
    },
  };
}

export interface AppointmentTimeRange {
  startsAt: Date;
  durationMinutes: number;
}

export function hasAppointmentConflict(
  candidate: AppointmentTimeRange,
  existing: AppointmentTimeRange[],
): boolean {
  const candidateEnd = candidate.startsAt.getTime() + candidate.durationMinutes * 60_000;
  return existing.some((appointment) => {
    const appointmentEnd =
      appointment.startsAt.getTime() + appointment.durationMinutes * 60_000;
    return candidate.startsAt.getTime() < appointmentEnd &&
      appointment.startsAt.getTime() < candidateEnd;
  });
}
