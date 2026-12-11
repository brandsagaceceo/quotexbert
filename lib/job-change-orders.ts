import { arePrivateCustomerProjectsEnabled } from "@/lib/contractor-crm/private-projects";

export function areJobChangeOrdersEnabled(): boolean {
  return process.env.JOB_CHANGE_ORDERS_ENABLED === "true" &&
    process.env.JOB_CHANGE_ORDERS_DATABASE_READY === "true";
}

export function getPrivateProjectChangeOrderLinkEpoch(): string | null {
  const epoch = process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_LINK_EPOCH?.trim();
  return epoch && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(epoch)
    ? epoch
    : null;
}

export function arePrivateProjectChangeOrdersEnabled(): boolean {
  return areJobChangeOrdersEnabled() && arePrivateCustomerProjectsEnabled() &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_ENABLED === "true" &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_DATABASE_READY === "true" &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_CHANGE_ORDERS_RATE_LIMIT_READY === "true" &&
    getPrivateProjectChangeOrderLinkEpoch() !== null;
}

function isOptionalInteger(value: unknown, min: number, max: number): value is number | null {
  return value === null || (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max);
}

export function parseJobChangeOrder(value: unknown): {
  title: string; scope: string; scheduleImpact: string; amountDeltaCents: number | null;
  materialsDeltaCents: number | null; labourDeltaCents: number | null; timelineDeltaDays: number | null;
} | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const amount = input.amountDeltaCents;
  const materials = input.materialsDeltaCents === undefined ? null : input.materialsDeltaCents;
  const labour = input.labourDeltaCents === undefined ? null : input.labourDeltaCents;
  const timeline = input.timelineDeltaDays === undefined ? null : input.timelineDeltaDays;
  if (typeof input.title !== "string" || !input.title.trim() || input.title.trim().length > 120 ||
      typeof input.scope !== "string" || !input.scope.trim() || input.scope.trim().length > 3000 ||
      typeof input.scheduleImpact !== "string" || input.scheduleImpact.trim().length > 1000 ||
      !isOptionalInteger(amount, -2_147_483_647, 2_147_483_647) ||
      !isOptionalInteger(materials, 0, 2_147_483_647) ||
      !isOptionalInteger(labour, 0, 2_147_483_647) ||
      !isOptionalInteger(timeline, -3650, 3650)) return null;
  return {
    title: input.title.trim(), scope: input.scope.trim(), scheduleImpact: input.scheduleImpact.trim(),
    amountDeltaCents: amount, materialsDeltaCents: materials, labourDeltaCents: labour, timelineDeltaDays: timeline,
  };
}
