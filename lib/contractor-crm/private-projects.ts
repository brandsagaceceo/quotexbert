import { isContractorCrmEnabled } from "@/lib/contractor-crm/policy";

export function arePrivateCustomerProjectsEnabled(): boolean {
  return isContractorCrmEnabled() &&
    process.env.CONTRACTOR_CUSTOMER_PROJECTS_ENABLED === "true" &&
    process.env.CONTRACTOR_CUSTOMER_PROJECTS_DATABASE_READY === "true";
}

export function parsePrivateProject(value: unknown): { title: string; description: string; category: string; status: "draft" | "archived" } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.title !== "string" || !input.title.trim() || input.title.trim().length > 120 ||
    typeof input.description !== "string" || !input.description.trim() || input.description.trim().length > 3000 ||
    typeof input.category !== "string" || !input.category.trim() || input.category.trim().length > 100 ||
    (input.status !== "draft" && input.status !== "archived")) return null;
  return { title: input.title.trim(), description: input.description.trim(), category: input.category.trim(), status: input.status };
}
