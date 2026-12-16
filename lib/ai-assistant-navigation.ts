export type AssistantNavigationIntent =
  | "saved_projects"
  | "estimate_history"
  | "visualizer"
  | "photo_estimate"
  | "post_job"
  | "find_contractors"
  | "compare_quotes"
  | "site_navigation";
export type ContractorOfficeNavigationIntent =
  | "office"
  | "profile"
  | "jobs"
  | "quotes"
  | "customers"
  | "appointments"
  | "finances"
  | "autopilot"
  | "timeline";

export function getContractorOfficeNavigationIntent(message: string): ContractorOfficeNavigationIntent | null {
  const normalized = message.toLowerCase().trim().replace(/[.!?]+$/, "");
  if (/^(?:(?:open|show|go to) (?:my )?virtual office(?: dashboard)?|open my contractor dashboard)$/.test(normalized)) return "office";
  if (/^(?:open|show|go to|manage) my (?:contractor )?profile$|^(?:open|start) (?:my )?contractor profile setup$|^(?:set up|setup|configure) (?:my )?(?:contractor )?profile$/.test(normalized) || /\b(?:set up|setup|configure)\b.{0,30}\b(?:contractor )?profile\b/.test(normalized)) return "profile";
  if (/^(?:(?:open|show|browse|search) (?:my )?jobs|find (?:suitable )?jobs|find jobs that fit (?:my )?(?:trade|profile|service area))$/.test(normalized)) return "jobs";
  if (/^(?:(?:open|show|manage) my quotes|manage contractor quotes|open my quote workspace)$/.test(normalized)) return "quotes";
  if (/^(?:(?:open|show|manage) my )?(?:customers|crm|customer records)$/.test(normalized) || /\b(?:manage|view|open)\b.{0,24}\b(?:customers|crm|customer records)\b/.test(normalized)) return "customers";
  if (/^(?:open|show|manage) my (?:private )?project timeline$/.test(normalized)) return "timeline";
  if (/^(?:(?:open|show|go to|manage) my )?(?:calendar|appointments|appointment calendar)$/.test(normalized) || /\b(?:open|manage|view|schedule)\b.{0,24}\b(?:appointments?|calendar)\b/.test(normalized)) return "appointments";
  if (/^(?:(?:open|show|manage|record) (?:my )?)?(?:finances|expenses|receipts|expense and receipt records)$/.test(normalized)) return "finances";
  if (/\b(?:record|manage|view|open|show)\b.{0,24}\b(?:expenses?|receipts?)\b/.test(normalized)) return "finances";
  if (/\b(?:where|how)\b.{0,40}\b(?:check|track|review|view|see|understand)\b.{0,40}\b(?:project )?(?:profitability|profit|margins?)\b/.test(normalized)) return "finances";
  if (/^(?:open|show|go to) (?:my )?autopilot settings$/.test(normalized)) return "autopilot";
  return null;
}

export function getAssistantNavigationIntent(
  message: string,
): AssistantNavigationIntent | null {
  const normalized = message.toLowerCase().trim();
  if (/\bvisualiz(?:e|es|ed|ing|ation|er)\b|\bvisualis(?:e|es|ed|ing|ation|er)\b/.test(normalized)) {
    return "visualizer";
  }
  if (/\b(?:compare|comparison)\b.{0,32}\bquotes?\b|\bquotes?\b.{0,32}\b(?:compare|comparison)\b/.test(normalized)) {
    return "compare_quotes";
  }
  if (
    /\b(?:photo|photos|image|images)\b.{0,32}\b(?:estimate|estimator|quote)\b|\b(?:estimate|estimator|quote)\b.{0,32}\b(?:photo|photos|image|images)\b|\bquick estimator\b|\bopen (?:the )?estimator\b/.test(normalized)
  ) {
    return "photo_estimate";
  }
  if (/\b(?:post|create|publish|list)\b.{0,24}\b(?:my )?(?:renovation )?(?:job|project)\b|\bjob posting\b/.test(normalized)) {
    return "post_job";
  }
  if (/\b(?:find|browse|search for|hire)\b.{0,24}\b(?:a )?(?:local )?contractors?\b|\bcontractor directory\b/.test(normalized)) {
    return "find_contractors";
  }
  if (/\b(?:website|site) navigation\b|\bhelp me navigate (?:(?:the|this) )?(?:site|website|quotexbert)\b|\bwhat can i do (?:here|on (?:this )?site)\b/.test(normalized)) {
    return "site_navigation";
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
