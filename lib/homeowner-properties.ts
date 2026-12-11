export function areHomeownerPropertiesEnabled(): boolean {
  return process.env.HOMEOWNER_PROPERTIES_ENABLED === "true" &&
    process.env.HOMEOWNER_PROPERTIES_DATABASE_READY === "true";
}

export function parseProperty(value: unknown): { name: string; address: string; notes: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 120 ||
      typeof input.address !== "string" || input.address.trim().length > 300 ||
      typeof input.notes !== "string" || input.notes.trim().length > 2000) return null;
  return { name: input.name.trim(), address: input.address.trim(), notes: input.notes.trim() };
}
