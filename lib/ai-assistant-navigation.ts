export type AssistantNavigationIntent = "saved_projects" | "estimate_history" | "visualizer";

export function getAssistantNavigationIntent(
  message: string,
): AssistantNavigationIntent | null {
  const normalized = message.toLowerCase();
  if (/\bvisualiz(?:e|es|ed|ing|ation|er)\b|\bvisualis(?:e|es|ed|ing|ation|er)\b/.test(normalized)) {
    return "visualizer";
  }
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
