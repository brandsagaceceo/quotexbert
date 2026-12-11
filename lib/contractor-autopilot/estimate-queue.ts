import { isContractorAutoPilotEnabled } from "@/lib/contractor-autopilot/flags";
import { areAutoPilotConversationPausesEnabled } from "@/lib/contractor-autopilot/conversation-pause";
import { isContractorAiTaskApprovalsDatabaseReady, isContractorAiTaskApprovalsEnabled } from "@/lib/contractor-ai-task-approvals/flags";

export function isAutoPilotEstimateQueueEnabled(): boolean {
  return process.env.CONTRACTOR_AUTOPILOT_ESTIMATE_QUEUE_ENABLED === "true" &&
    isContractorAutoPilotEnabled() && areAutoPilotConversationPausesEnabled() &&
    isContractorAiTaskApprovalsEnabled() && isContractorAiTaskApprovalsDatabaseReady();
}
