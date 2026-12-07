export function isContractorAiTaskApprovalsEnabled(): boolean {
  return process.env.CONTRACTOR_AI_TASK_APPROVALS_ENABLED === "true";
}

export function isContractorAiTaskApprovalsDatabaseReady(): boolean {
  return process.env.CONTRACTOR_AI_TASK_APPROVALS_DATABASE_READY === "true";
}
