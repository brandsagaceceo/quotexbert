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

export function isLeadCreditUnlocksEnabled(): boolean {
  return isLeadCreditsEnabled() && isLeadCreditRefundsEnabled();
}

export function isUniversalLeadCreditRefundsDatabaseReady(): boolean {
  return (
    process.env.LEAD_CREDITS_DATABASE_READY === "true" &&
    process.env.LEAD_CREDIT_REFUNDS_DATABASE_READY === "true" &&
    process.env.UNIVERSAL_CREDITS_DATABASE_READY === "true" &&
    process.env.UNIVERSAL_LEAD_CREDIT_REFUNDS_DATABASE_READY === "true"
  );
}

export function isUniversalLeadCreditRefundsEnabled(): boolean {
  return (
    isLeadCreditRefundsEnabled() &&
    isUniversalCreditsEnabled() &&
    process.env.UNIVERSAL_LEAD_CREDIT_REFUNDS_ENABLED === "true" &&
    isUniversalLeadCreditRefundsDatabaseReady()
  );
}

export function isAiPrepaidCreditsEnabled(): boolean {
  return (
    process.env.AI_PREPAID_CREDITS_ENABLED === "true" &&
    process.env.AI_PREPAID_CREDITS_DATABASE_READY === "true"
  );
}

export function isAdminCreditAdjustmentsEnabled(): boolean {
  return (
    process.env.ADMIN_CREDIT_ADJUSTMENTS_ENABLED === "true" &&
    process.env.LEAD_CREDITS_DATABASE_READY === "true" &&
    process.env.AI_PREPAID_CREDITS_DATABASE_READY === "true"
  );
}

export function isContractorAiCreditSpendingEnabled(): boolean {
  return (
    process.env.CONTRACTOR_AI_CREDIT_SPENDING_ENABLED === "true" &&
    process.env.CONTRACTOR_AI_CREDIT_SPENDING_DATABASE_READY === "true" &&
    isAiPrepaidCreditsEnabled()
  );
}

export function isAiCreditBalanceAlertsEnabled(): boolean {
  return (
    process.env.AI_CREDIT_BALANCE_ALERTS_ENABLED === "true" &&
    process.env.AI_CREDIT_BALANCE_ALERTS_DATABASE_READY === "true" &&
    isContractorAiCreditSpendingEnabled()
  );
}

export function isUniversalAiCreditFallbackDatabaseReady(): boolean {
  return (
    process.env.UNIVERSAL_AI_CREDIT_FALLBACK_DATABASE_READY === "true" &&
    process.env.UNIVERSAL_CREDITS_DATABASE_READY === "true"
  );
}

export function isUniversalAiCreditFallbackEnabled(): boolean {
  return (
    process.env.UNIVERSAL_AI_CREDIT_FALLBACK_ENABLED === "true" &&
    isUniversalAiCreditFallbackDatabaseReady() &&
    isContractorAiCreditSpendingEnabled() &&
    isUniversalCreditsEnabled()
  );
}

export function isUniversalCreditsEnabled(): boolean {
  return (
    process.env.UNIVERSAL_CREDITS_ENABLED === "true" &&
    process.env.UNIVERSAL_CREDITS_DATABASE_READY === "true"
  );
}

export function isSubscriptionCreditGrantsEnabled(): boolean {
  return (
    process.env.SUBSCRIPTION_CREDIT_GRANTS_ENABLED === "true" &&
    process.env.SUBSCRIPTION_CREDIT_GRANTS_DATABASE_READY === "true" &&
    isLeadCreditsEnabled() &&
    isAiPrepaidCreditsEnabled()
  );
}

export function isContractorTrialsEnabled(): boolean {
  return (
    process.env.CONTRACTOR_TRIALS_ENABLED === "true" &&
    process.env.CONTRACTOR_TRIALS_DATABASE_READY === "true" &&
    isSubscriptionCreditGrantsEnabled()
  );
}

export function isProposedSubscriptionsEnabled(): boolean {
  return (
    process.env.PROPOSED_SUBSCRIPTIONS_ENABLED === "true" &&
    process.env.PROPOSED_SUBSCRIPTIONS_DATABASE_READY === "true" &&
    isContractorTrialsEnabled()
  );
}

export function isUniversalCreditPurchasesEnabled(): boolean {
  return (
    process.env.UNIVERSAL_CREDIT_PURCHASES_ENABLED === "true" &&
    process.env.UNIVERSAL_CREDIT_PURCHASES_DATABASE_READY === "true" &&
    isUniversalCreditsEnabled()
  );
}

export function isStripeCreditReversalReviewEnabled(): boolean {
  return (
    process.env.STRIPE_CREDIT_REVERSAL_REVIEW_ENABLED === "true" &&
    process.env.STRIPE_CREDIT_REVERSAL_REVIEW_DATABASE_READY === "true" &&
    process.env.UNIVERSAL_CREDITS_DATABASE_READY === "true"
  );
}

export function isContractorMonthlyCreditTopUpsEnabled(): boolean {
  return (
    process.env.CONTRACTOR_MONTHLY_CREDIT_TOPUPS_ENABLED === "true" &&
    isContractorMonthlyCreditTopUpsDatabaseReady() &&
    process.env.CONTRACTOR_MONTHLY_CREDIT_TOPUPS_TAX_READY === "true" &&
    isUniversalCreditPurchasesEnabled()
  );
}

export function isContractorMonthlyCreditTopUpsDatabaseReady(): boolean {
  return process.env.CONTRACTOR_MONTHLY_CREDIT_TOPUPS_DATABASE_READY === "true";
}
