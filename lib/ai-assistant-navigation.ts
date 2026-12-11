export type AssistantNavigationIntent = "saved_projects" | "estimate_history" | "visualizer";
export type ContractorOfficeNavigationIntent = "customers" | "appointments" | "finances" | "autopilot" | "timeline";

export function getContractorOfficeNavigationIntent(message: string): ContractorOfficeNavigationIntent | null {
  const normalized = message.toLowerCase().trim().replace(/[.!?]+$/, "");
  if (/^(?:open|show) my (?:customers|crm)$/.test(normalized)) return "customers";
  if (/^(?:open|show) my (?:private )?project timeline$/.test(normalized)) return "timeline";
  if (/^(?:open|show) my (?:calendar|appointments)$/.test(normalized)) return "appointments";
  if (/^(?:open|show) my (?:finances|expenses)$/.test(normalized)) return "finances";
  if (/^(?:open|show) (?:my )?autopilot settings$/.test(normalized)) return "autopilot";
  return null;
}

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
