import { arePrivateCustomerProjectsEnabled } from "@/lib/contractor-crm/private-projects";

export function areProjectMilestonesEnabled(): boolean {
  return process.env.SAVED_PROJECT_MILESTONES_ENABLED === "true" &&
    process.env.SAVED_PROJECT_MILESTONES_DATABASE_READY === "true";
}

export function areContractorProjectMilestonesEnabled(): boolean {
  return arePrivateCustomerProjectsEnabled() &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_MILESTONES_ENABLED === "true" &&
    process.env.SAVED_PROJECT_MILESTONES_DATABASE_READY === "true";
}

export type MilestoneInput = {
  title: string;
  notes: string;
  plannedDate: string | null;
  status: "planned" | "in_progress" | "completed";
};

export function parseMilestone(value: unknown): MilestoneInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.title !== "string" || !input.title.trim() || input.title.trim().length > 120 ||
      typeof input.notes !== "string" || input.notes.trim().length > 2000 ||
      (input.status !== "planned" && input.status !== "in_progress" && input.status !== "completed")) return null;
  let plannedDate: string | null = null;
  if (input.plannedDate !== null && input.plannedDate !== "") {
    if (typeof input.plannedDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.plannedDate)) return null;
    const parsed = new Date(`${input.plannedDate}T00:00:00.000Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== input.plannedDate) return null;
    plannedDate = input.plannedDate;
  }
  return { title: input.title.trim(), notes: input.notes.trim(), plannedDate, status: input.status };
}
