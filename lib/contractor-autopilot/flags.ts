import { isContractorAiCreditSpendingEnabled } from "@/lib/credit-flags";

export function isContractorAutoPilotDatabaseReady(): boolean {
  return process.env.CONTRACTOR_AUTOPILOT_DATABASE_READY === "true";
}

export function isContractorAutoPilotEnabled(): boolean {
  return (
    process.env.CONTRACTOR_AUTOPILOT_ENABLED === "true" &&
    isContractorAutoPilotDatabaseReady() &&
    isContractorAiCreditSpendingEnabled() &&
    process.env.QUOTEXBERT_AI_ENABLED === "true"
  );
}
