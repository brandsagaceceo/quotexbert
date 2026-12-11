import { areHomeownerPropertiesEnabled } from "@/lib/homeowner-properties";

export function arePropertyRecordsEnabled(): boolean {
  return areHomeownerPropertiesEnabled() &&
    process.env.HOMEOWNER_PROPERTY_RECORDS_ENABLED === "true" &&
    process.env.HOMEOWNER_PROPERTY_RECORDS_DATABASE_READY === "true";
}

export function arePropertyRecordCostBasesEnabled(): boolean {
  return arePropertyRecordsEnabled() &&
    process.env.HOMEOWNER_PROPERTY_RECORD_COST_BASIS_ENABLED === "true" &&
    process.env.HOMEOWNER_PROPERTY_RECORD_COST_BASIS_DATABASE_READY === "true";
}

export function arePropertyRecordProjectLinksEnabled(): boolean {
  return arePropertyRecordsEnabled() &&
    process.env.HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_ENABLED === "true" &&
    process.env.HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_DATABASE_READY === "true";
}

export function parsePropertyRecordCostBasis(value: unknown): "actual" | "estimated" | "unspecified" | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const basis = (value as Record<string, unknown>).costBasis;
  return basis === undefined || basis === "unspecified" ? "unspecified" :
    basis === "actual" || basis === "estimated" ? basis : null;
}

export function parsePropertyRecord(value: unknown): {
  kind: "renovation" | "maintenance" | "future_plan";
  title: string; occurredOn: string | null; contractorName: string; costCents: number | null; notes: string;
} | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const costCents = input.costCents;
  if ((input.kind !== "renovation" && input.kind !== "maintenance" && input.kind !== "future_plan") ||
      typeof input.title !== "string" || !input.title.trim() || input.title.trim().length > 120 ||
      typeof input.contractorName !== "string" || input.contractorName.trim().length > 120 ||
      typeof input.notes !== "string" || input.notes.trim().length > 2000 ||
      (costCents !== null && (typeof costCents !== "number" || !Number.isInteger(costCents) || costCents < 0 || costCents > 2_147_483_647))) return null;
  let occurredOn: string | null = null;
  if (input.occurredOn !== null && input.occurredOn !== "") {
    if (typeof input.occurredOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.occurredOn)) return null;
    const date = new Date(`${input.occurredOn}T00:00:00.000Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== input.occurredOn) return null;
    occurredOn = input.occurredOn;
  }
  return { kind: input.kind, title: input.title.trim(), occurredOn, contractorName: input.contractorName.trim(), costCents, notes: input.notes.trim() };
}
