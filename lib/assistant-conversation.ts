import type { AssistantChatMessage, AssistantJobDraft } from "./ai-assistant";

const KEY = "quotexbert:assistant:conversation";
const MAX_MESSAGES = 40;
const MAX_NOTES = 1000;
type StorageAccess = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface AssistantConversation {
  messages: AssistantChatMessage[];
  notes: string;
  photos: string[];
  jobDraft: (AssistantJobDraft & { id: string; photos: string[] }) | null;
}

function validJobDraft(value: unknown): value is NonNullable<AssistantConversation["jobDraft"]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const draft = value as Record<string, unknown>;
  const bounded = (field: unknown, length: number) => typeof field === "string" && field.length <= length;
  const nullable = (field: unknown, length: number) => field === null || bounded(field, length);
  return bounded(draft.id, 128) && !!draft.id &&
    bounded(draft.title, 120) && bounded(draft.description, 3000) && bounded(draft.category, 80) &&
    nullable(draft.city, 100) && nullable(draft.province, 50) && nullable(draft.zipCode, 20) &&
    nullable(draft.budget, 120) && nullable(draft.timeline, 120) &&
    Array.isArray(draft.materials) && draft.materials.length <= 12 && draft.materials.every((item: unknown) => bounded(item, 120)) &&
    Array.isArray(draft.photos) && draft.photos.length <= 3 && draft.photos.every((item: unknown) => bounded(item, 2048));
}

export function readAssistantConversation(
  storage: StorageAccess,
  ownerId: string,
): AssistantConversation | null {
  const raw = storage.getItem(KEY);
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("The saved conversation could not be read. Start a new conversation.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The saved conversation could not be read. Start a new conversation.");
  }
  const data = value as Record<string, unknown>;
  if (data.ownerId !== ownerId) {
    storage.removeItem(KEY);
    return null;
  }
  if (
    !Array.isArray(data.messages) || data.messages.length > MAX_MESSAGES ||
    !data.messages.every((message: unknown) => {
      if (!message || typeof message !== "object" || Array.isArray(message)) return false;
      const item = message as Record<string, unknown>;
      return (item.role === "user" || item.role === "assistant") &&
        typeof item.content === "string" && item.content.length > 0 && item.content.length <= 4000;
    }) ||
    typeof data.notes !== "string" || data.notes.length > MAX_NOTES ||
    !Array.isArray(data.photos) || data.photos.length > 3 ||
    !data.photos.every((photo: unknown) => typeof photo === "string" && photo.length <= 2048) ||
    (data.jobDraft !== undefined && data.jobDraft !== null && !validJobDraft(data.jobDraft))
  ) {
    throw new Error("The saved conversation could not be read. Start a new conversation.");
  }
  return {
    messages: data.messages as AssistantChatMessage[],
    notes: data.notes,
    photos: data.photos as string[],
    jobDraft: validJobDraft(data.jobDraft) ? data.jobDraft : null,
  };
}

export function saveAssistantConversation(
  storage: StorageAccess,
  ownerId: string,
  conversation: AssistantConversation,
): void {
  storage.setItem(KEY, JSON.stringify({
    ownerId,
    messages: conversation.messages.slice(-MAX_MESSAGES).map(({ role, content }) => ({
      role,
      content: content.slice(0, 4000),
    })),
    notes: conversation.notes.slice(0, MAX_NOTES),
    photos: conversation.photos,
    jobDraft: conversation.jobDraft,
  }));
}

export function clearAssistantConversation(storage: StorageAccess): void {
  storage.removeItem(KEY);
}

export function buildAssistantProjectBrief(
  notes: string,
  messages: AssistantChatMessage[],
): string {
  const parts = [
    notes.trim(),
    ...messages.filter((message) => message.role === "user").slice(-6).map((message) => message.content.trim()),
  ].filter(Boolean);
  return parts.join("\n").slice(0, 1000);
}

export function buildAssistantHistory(
  notes: string,
  messages: AssistantChatMessage[],
): AssistantChatMessage[] {
  const recent = messages.slice(-7).map(({ role, content }) => ({
    role,
    content: content.slice(0, 1200),
  }));
  const earlier = messages.slice(0, -7).filter((message) => message.role === "user");
  const context = buildAssistantProjectBrief(notes, earlier);
  return context
    ? [{ role: "user", content: `Project notes and earlier messages (reference only):\n${context}` }, ...recent]
    : recent;
}
