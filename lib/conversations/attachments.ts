const ROOT = "conversation-images";

export function canUploadConversationImages(): boolean {
  if (process.env.CONVERSATION_IMAGES_ENABLED !== "true") return false;
  if (process.env.VERCEL_ENV === "production") {
    return process.env.CONVERSATION_IMAGES_LIVE_APPROVED === "true";
  }
  return process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" &&
    process.env.CONVERSATION_IMAGES_PREVIEW_ENABLED === "true";
}

export function isConversationImagePath(pathname: string, conversationId: string): boolean {
  const parts = pathname.split("/");
  return parts.length === 3 && parts[0] === ROOT &&
    /^[A-Za-z0-9_-]+$/.test(conversationId) && parts[1] === conversationId &&
    /^[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/.test(parts[2] || "");
}

export function conversationImagePath(conversationId: string, filename: string): string {
  const pathname = `${ROOT}/${conversationId}/${filename}`;
  if (!isConversationImagePath(pathname, conversationId)) throw new Error("INVALID_CONVERSATION_IMAGE_PATH");
  return pathname;
}

export function conversationImageFromAttachments(attachments: unknown, conversationId: string): string | null {
  if (typeof attachments !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(attachments);
    if (!Array.isArray(parsed) || parsed.length !== 1 || typeof parsed[0] !== "string") return null;
    return isConversationImagePath(parsed[0], conversationId) ? parsed[0] : null;
  } catch {
    return null;
  }
}
