export type AssistantNavigationIntent = "saved_projects" | "estimate_history";

export function getAssistantNavigationIntent(
  message: string,
): AssistantNavigationIntent | null {
  const normalized = message.toLowerCase();
  if (
    normalized.includes("saved project") ||
    normalized.includes("saved draft") ||
    normalized.includes("project drafts")
  ) {
    return "saved_projects";
  }
  if (
    normalized.includes("my estimate") ||
    normalized.includes("estimate history")
  ) {
    return "estimate_history";
  }
  return null;
}
