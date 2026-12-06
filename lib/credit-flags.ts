export function isLeadCreditsEnabled(): boolean {
  return (
    process.env.LEAD_CREDITS_ENABLED === "true" &&
    process.env.LEAD_CREDITS_DATABASE_READY === "true"
  );
}

export function isLeadCreditRefundsEnabled(): boolean {
  return (
    process.env.LEAD_CREDITS_DATABASE_READY === "true" &&
    process.env.LEAD_CREDIT_REFUNDS_ENABLED === "true" &&
    process.env.LEAD_CREDIT_REFUNDS_DATABASE_READY === "true"
  );
}

export function isAiPrepaidCreditsEnabled(): boolean {
  return (
    process.env.AI_PREPAID_CREDITS_ENABLED === "true" &&
    process.env.AI_PREPAID_CREDITS_DATABASE_READY === "true"
  );
}

export function isUniversalCreditsEnabled(): boolean {
  return (
    process.env.UNIVERSAL_CREDITS_ENABLED === "true" &&
    process.env.UNIVERSAL_CREDITS_DATABASE_READY === "true"
  );
}
