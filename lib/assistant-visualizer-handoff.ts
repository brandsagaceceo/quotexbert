const HANDOFF_KEY = "quotexbert:assistant:visualizer";
const MAX_AGE_MS = 15 * 60 * 1000;

type HandoffStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type HandoffResult =
  | { status: "ready"; description: string }
  | { status: "missing" | "invalid" | "expired" | "wrong_account" };

export type PendingAssistantDescription = { ownerId: string; description: string };

export function getVisibleAssistantDescription(
  pending: PendingAssistantDescription | null,
  ownerId: string | null,
): string | null {
  return pending && ownerId && pending.ownerId === ownerId ? pending.description : null;
}

export function saveAssistantVisualizerHandoff(
  storage: HandoffStorage,
  ownerId: string,
  description: string,
  now = Date.now(),
): void {
  const text = description.trim();
  if (!ownerId || !text || text.length > 1000) {
    throw new Error("Provide a description of up to 1,000 characters for your signed-in account.");
  }
  storage.setItem(HANDOFF_KEY, JSON.stringify({ ownerId, description: text, createdAt: now }));
}

export function takeAssistantVisualizerHandoff(
  storage: HandoffStorage,
  ownerId: string | null,
  now = Date.now(),
): HandoffResult {
  const raw = storage.getItem(HANDOFF_KEY);
  if (raw === null) return { status: "missing" };
  storage.removeItem(HANDOFF_KEY);
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { status: "invalid" };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { status: "invalid" };
  const data = value as Record<string, unknown>;
  if (
    typeof data.ownerId !== "string" || !data.ownerId ||
    typeof data.description !== "string" || !data.description.trim() ||
    data.description.length > 1000 ||
    typeof data.createdAt !== "number" || !Number.isSafeInteger(data.createdAt)
  ) return { status: "invalid" };
  if (data.ownerId !== ownerId) return { status: "wrong_account" };
  const age = now - data.createdAt;
  if (age < 0 || age > MAX_AGE_MS) return { status: "expired" };
  return { status: "ready", description: data.description.trim() };
}
