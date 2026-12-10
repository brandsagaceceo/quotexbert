export const CUSTOMER_STATUSES = ["new", "active", "completed", "inactive"] as const;
export const CUSTOMER_SOURCES = ["manual", "external", "quotexbert"] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];
export type CustomerSource = (typeof CUSTOMER_SOURCES)[number];

export function isContractorCrmEnabled(): boolean {
  if (process.env.CONTRACTOR_CRM_ENABLED !== "true" || process.env.CONTRACTOR_CRM_DATABASE_READY !== "true") return false;
  if (process.env.VERCEL_ENV === "production") return true;
  return process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" &&
    process.env.CONTRACTOR_CRM_PREVIEW_ENABLED === "true";
}

export type CustomerInput = {
  name: string;
  email: string | null;
  phone: string | null;
  status: CustomerStatus;
  notes: string;
  nextFollowUpAt: Date | null;
};

export function parseCustomerInput(value: unknown): CustomerInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const status = CUSTOMER_STATUSES.find((item) => item === input.status);
  if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 120 ||
    typeof input.email !== "string" || input.email.trim().length > 254 ||
    typeof input.phone !== "string" || input.phone.trim().length > 40 ||
    typeof input.notes !== "string" || input.notes.length > 10_000 ||
    !status ||
    typeof input.nextFollowUpAt !== "string") return null;
  const email = input.email.trim();
  const phone = input.phone.trim();
  if ((email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) || /[\r\n]/.test(phone)) return null;
  let nextFollowUpAt: Date | null = null;
  if (input.nextFollowUpAt) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.nextFollowUpAt)) return null;
    nextFollowUpAt = new Date(input.nextFollowUpAt);
    if (!Number.isFinite(nextFollowUpAt.getTime()) || nextFollowUpAt.toISOString() !== input.nextFollowUpAt) return null;
  }
  return {
    name: input.name.trim(), email: email || null, phone: phone || null,
    status, notes: input.notes.trim(), nextFollowUpAt,
  };
}
