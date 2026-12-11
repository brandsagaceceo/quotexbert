import { OPENAI_MODELS } from "@/lib/openai-client";

export function getAutoPilotModel(): string {
  return process.env.CONTRACTOR_AUTOPILOT_ECONOMICAL_MODEL_ENABLED === "true"
    ? OPENAI_MODELS.costEffective
    : OPENAI_MODELS.homeownerAssistant;
}
