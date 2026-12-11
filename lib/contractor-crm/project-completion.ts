import { arePrivateCustomerProjectsEnabled } from "@/lib/contractor-crm/private-projects";

export function getPrivateProjectCompletionLinkEpoch(): string | null {
  const epoch = process.env.CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_LINK_EPOCH?.trim();
  return epoch && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(epoch)
    ? epoch
    : null;
}

export function arePrivateProjectCompletionsEnabled(): boolean {
  return arePrivateCustomerProjectsEnabled() &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_ENABLED === "true" &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_DATABASE_READY === "true" &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_COMPLETION_RATE_LIMIT_READY === "true" &&
    getPrivateProjectCompletionLinkEpoch() !== null;
}

export function parsePrivateProjectCompletionDate(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

export function parsePrivateProjectCompletionNotes(value: unknown, required = false): string | null {
  if (typeof value !== "string") return required ? null : "";
  const notes = value.replace(/<[^>]*>/g, "").trim();
  if (notes.length > 2000 || (required && !notes)) return null;
  return notes;
}
