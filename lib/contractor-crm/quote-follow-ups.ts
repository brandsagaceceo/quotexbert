import { isContractorCrmEnabled } from "@/lib/contractor-crm/policy";

export function areQuoteFollowUpsEnabled(): boolean {
  return isContractorCrmEnabled() && process.env.CONTRACTOR_QUOTE_FOLLOWUPS_ENABLED === "true" &&
    process.env.CONTRACTOR_QUOTE_FOLLOWUPS_DATABASE_READY === "true";
}

export function areQuoteFollowUpRemindersEnabled(): boolean {
  return areQuoteFollowUpsEnabled() &&
    process.env.CONTRACTOR_QUOTE_FOLLOWUP_REMINDERS_ENABLED === "true" &&
    process.env.CONTRACTOR_QUOTE_FOLLOWUP_REMINDERS_DATABASE_READY === "true";
}

export function parseQuoteFollowUp(value: unknown): { dueAt: Date; note: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.dueAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.dueAt) ||
    typeof input.note !== "string" || input.note.length > 1000) return null;
  const dueAt = new Date(input.dueAt);
  if (!Number.isFinite(dueAt.getTime()) || dueAt.toISOString() !== input.dueAt) return null;
  return { dueAt, note: input.note.trim() };
}
