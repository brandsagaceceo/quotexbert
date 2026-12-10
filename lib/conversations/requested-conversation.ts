export function resolveRequestedConversation<T extends { id: string }>(
  search: string,
  conversations: readonly T[],
): { requested: false } | { requested: true; conversation: T | null } {
  const id = new URLSearchParams(search).get("conversationId");
  if (id === null) return { requested: false };
  return {
    requested: true,
    conversation: conversations.find((conversation) => conversation.id === id) ?? null,
  };
}
