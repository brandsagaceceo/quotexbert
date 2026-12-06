export interface AppointmentCalendarEvent {
  id: string;
  title: string;
  startsAt: Date;
  durationMinutes: number;
  note: string | null;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function formatIcsUtc(value: Date): string {
  return value.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function foldIcsLine(line: string): string {
  const folded: string[] = [];
  let current = "";
  let currentBytes = 0;

  for (const character of Array.from(line)) {
    const characterBytes = new TextEncoder().encode(character).length;
    if (currentBytes + characterBytes > 75) {
      folded.push(current);
      current = ` ${character}`;
      currentBytes = characterBytes + 1;
    } else {
      current += character;
      currentBytes += characterBytes;
    }
  }
  folded.push(current);
  return folded.join("\r\n");
}

export function createAppointmentIcs(
  appointment: AppointmentCalendarEvent,
  timestamp = new Date(),
): string {
  const endsAt = new Date(
    appointment.startsAt.getTime() + appointment.durationMinutes * 60_000,
  );
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//QuoteXbert//Job Appointment//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(appointment.id)}@quotexbert.com`,
    `DTSTAMP:${formatIcsUtc(timestamp)}`,
    `DTSTART:${formatIcsUtc(appointment.startsAt)}`,
    `DTEND:${formatIcsUtc(endsAt)}`,
    `SUMMARY:${escapeIcsText(appointment.title)}`,
    ...(appointment.note ? [`DESCRIPTION:${escapeIcsText(appointment.note)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}
