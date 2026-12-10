export type SeoWeeklySchedule = 3 | 4 | 5;

export function isSeoWeeklySchedule(
  value: unknown,
): value is SeoWeeklySchedule {
  return value === 3 || value === 4 || value === 5;
}

export function nextSeoPublicationSlot(
  now: Date,
  weeklyLimit: SeoWeeklySchedule,
): Date {
  const weekdays =
    weeklyLimit === 3
      ? [1, 3, 5]
      : weeklyLimit === 4
        ? [1, 2, 4, 5]
        : [1, 2, 3, 4, 5];
  const next = new Date(now);
  next.setUTCHours(14, 0, 0, 0);
  for (let offset = 0; offset < 7; offset++) {
    const candidate = new Date(next);
    candidate.setUTCDate(next.getUTCDate() + offset);
    if (weekdays.includes(candidate.getUTCDay()) && candidate >= now)
      return candidate;
  }

  throw new Error("Unable to calculate an SEO publication slot");
}

export function isSeoPublicationDay(
  now: Date,
  weeklyLimit: SeoWeeklySchedule,
): boolean {
  const midnight = new Date(now);
  midnight.setUTCHours(0, 0, 0, 0);
  const slot = nextSeoPublicationSlot(midnight, weeklyLimit);
  return (
    slot.getUTCDate() === now.getUTCDate() &&
    slot.getUTCMonth() === now.getUTCMonth() &&
    slot.getUTCFullYear() === now.getUTCFullYear() &&
    now >= slot
  );
}

export function utcWeekStart(now: Date): Date {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  return start;
}
