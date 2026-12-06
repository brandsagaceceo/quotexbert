export function isLeadCreditsEnabled(): boolean {
  return (
    process.env.LEAD_CREDITS_ENABLED === "true" &&
    process.env.LEAD_CREDITS_DATABASE_READY === "true"
  );
}

export function isAiPrepaidCreditsEnabled(): boolean {
  return (
    process.env.AI_PREPAID_CREDITS_ENABLED === "true" &&
    process.env.AI_PREPAID_CREDITS_DATABASE_READY === "true"
  );
}
