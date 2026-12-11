export function areJobChangeOrdersEnabled(): boolean {
  return process.env.JOB_CHANGE_ORDERS_ENABLED === "true" &&
    process.env.JOB_CHANGE_ORDERS_DATABASE_READY === "true";
}

export function parseJobChangeOrder(value: unknown): {
  title: string; scope: string; scheduleImpact: string; amountDeltaCents: number | null;
} | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const amount = input.amountDeltaCents;
  if (typeof input.title !== "string" || !input.title.trim() || input.title.trim().length > 120 ||
      typeof input.scope !== "string" || !input.scope.trim() || input.scope.trim().length > 3000 ||
      typeof input.scheduleImpact !== "string" || input.scheduleImpact.trim().length > 1000 ||
      (amount !== null && (typeof amount !== "number" || !Number.isInteger(amount) || Math.abs(amount) > 2_147_483_647))) return null;
  return { title: input.title.trim(), scope: input.scope.trim(), scheduleImpact: input.scheduleImpact.trim(), amountDeltaCents: amount };
}
