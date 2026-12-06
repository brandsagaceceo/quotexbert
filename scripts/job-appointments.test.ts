import assert from "node:assert/strict";
import {
  canRequestJobAppointment,
  getAppointmentParticipantRole,
  hasAppointmentConflict,
  parseAppointmentInput,
} from "../lib/job-appointments/policy";
import { areJobAppointmentsEnabled } from "../lib/job-appointments/flags";
import { createAppointmentIcs } from "../lib/job-appointments/ical";
import { getNotificationActionUrl } from "../lib/notification-action-url";

const assignedJob = {
  homeownerId: "homeowner-1",
  contractorId: "contractor-1",
  acceptedById: null,
  status: "assigned",
};

assert.equal(getAppointmentParticipantRole("homeowner-1", "homeowner", assignedJob), "homeowner");
assert.equal(getAppointmentParticipantRole("contractor-1", "contractor", assignedJob), "contractor");
assert.equal(getAppointmentParticipantRole("stranger", "homeowner", assignedJob), null);
assert.equal(getAppointmentParticipantRole("contractor-1", "homeowner", assignedJob), null);
assert.equal(
  getAppointmentParticipantRole(
    "contractor-1",
    "contractor",
    { ...assignedJob, acceptedById: "contractor-2" },
  ),
  null,
);
assert.equal(canRequestJobAppointment(assignedJob), true);
assert.equal(canRequestJobAppointment({ ...assignedJob, status: "open" }), false);
assert.equal(
  canRequestJobAppointment({ ...assignedJob, contractorId: null, acceptedById: null }),
  false,
);

const now = new Date("2026-01-01T00:00:00.000Z");
const validInput = {
  startsAt: "2026-01-02T10:00:00.000Z",
  timeZone: "America/Toronto",
  durationMinutes: 60,
  note: "Site visit",
};
assert.equal(parseAppointmentInput(validInput, now).ok, true);
assert.equal(parseAppointmentInput({ ...validInput, startsAt: "2025-12-31T23:00:00.000Z" }, now).ok, false);
assert.equal(parseAppointmentInput({ ...validInput, startsAt: "2026-01-02T10:00:00" }, now).ok, false);
assert.equal(parseAppointmentInput({ ...validInput, durationMinutes: 45 }, now).ok, false);
assert.equal(parseAppointmentInput({ ...validInput, timeZone: "not/a-timezone" }, now).ok, false);
assert.equal(parseAppointmentInput({ ...validInput, note: "x".repeat(1001) }, now).ok, false);

const start = new Date("2026-01-02T10:00:00.000Z");
assert.equal(
  hasAppointmentConflict(
    { startsAt: start, durationMinutes: 60 },
    [{ startsAt: new Date("2026-01-02T10:30:00.000Z"), durationMinutes: 30 }],
  ),
  true,
);
assert.equal(
  hasAppointmentConflict(
    { startsAt: start, durationMinutes: 60 },
    [{ startsAt: new Date("2026-01-02T11:00:00.000Z"), durationMinutes: 30 }],
  ),
  false,
);
const appointmentIcs = createAppointmentIcs(
  {
    id: "appointment-1",
    title: "Kitchen, renovation",
    startsAt: start,
    durationMinutes: 60,
    note: "Bring sample;\nconfirm access",
  },
  new Date("2026-01-01T00:00:00.000Z"),
);
assert.match(appointmentIcs, /DTSTART:20260102T100000Z/);
assert.match(appointmentIcs, /DTEND:20260102T110000Z/);
assert.match(appointmentIcs, /SUMMARY:Kitchen\\, renovation/);
assert.match(appointmentIcs, /DESCRIPTION:Bring sample\\;\\nconfirm access/);
assert.match(appointmentIcs, /\r\nEND:VCALENDAR\r\n$/);
const longAppointmentIcs = createAppointmentIcs(
  {
    id: "appointment-2",
    title: "Renovation ".repeat(20),
    startsAt: start,
    durationMinutes: 60,
    note: "é".repeat(80),
  },
  new Date("2026-01-01T00:00:00.000Z"),
);
assert.ok(
  longAppointmentIcs
    .split("\r\n")
    .filter(Boolean)
    .every((line) => new TextEncoder().encode(line).length <= 75),
);

const appointmentsEnabled = process.env.JOB_APPOINTMENTS_ENABLED;
const appointmentsDatabaseReady = process.env.JOB_APPOINTMENTS_DATABASE_READY;
delete process.env.JOB_APPOINTMENTS_ENABLED;
delete process.env.JOB_APPOINTMENTS_DATABASE_READY;
assert.equal(areJobAppointmentsEnabled(), false);
process.env.JOB_APPOINTMENTS_ENABLED = "true";
assert.equal(areJobAppointmentsEnabled(), false);
process.env.JOB_APPOINTMENTS_DATABASE_READY = "true";
assert.equal(areJobAppointmentsEnabled(), true);
if (appointmentsEnabled === undefined) delete process.env.JOB_APPOINTMENTS_ENABLED;
else process.env.JOB_APPOINTMENTS_ENABLED = appointmentsEnabled;
if (appointmentsDatabaseReady === undefined) delete process.env.JOB_APPOINTMENTS_DATABASE_READY;
else process.env.JOB_APPOINTMENTS_DATABASE_READY = appointmentsDatabaseReady;

assert.equal(
  getNotificationActionUrl({
    type: "JOB_APPOINTMENT_REQUESTED",
    relatedType: "job",
    relatedId: "job /1",
    payload: { recipientRole: "contractor" },
  }),
  "/profile?tab=accepted-jobs&appointmentJobId=job%20%2F1",
);
assert.equal(
  getNotificationActionUrl({
    type: "JOB_APPOINTMENT_CONFIRMED",
    relatedType: "job",
    relatedId: "job-2",
    payload: { recipientRole: "homeowner" },
  }),
  "/homeowner/jobs/job-2",
);

console.log("Job appointment policy and validation tests passed");
