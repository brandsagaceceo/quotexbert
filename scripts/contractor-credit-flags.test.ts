import assert from "node:assert/strict";
import {
  isAiPrepaidCreditsEnabled,
  isContractorTrialsEnabled,
  isContractorAiCreditSpendingEnabled,
  isLeadCreditRefundsEnabled,
  isLeadCreditsEnabled,
  isLeadCreditUnlocksEnabled,
  isProposedSubscriptionsEnabled,
  isSubscriptionCreditGrantsEnabled,
  isUniversalCreditPurchasesEnabled,
  isUniversalCreditsEnabled,
  isUniversalAiCreditFallbackDatabaseReady,
  isUniversalAiCreditFallbackEnabled,
  isUniversalLeadCreditRefundsDatabaseReady,
  isUniversalLeadCreditRefundsEnabled,
} from "@/lib/credit-flags";
import {
  postAiCreditEntry,
  grantContractorCreditAllowance,
  grantPaidSubscriptionCredits,
  postLeadCreditEntry,
  purchaseUniversalCreditBundle,
  postUniversalCreditEntry,
} from "@/lib/contractor-credits";

const flagNames = [
  "LEAD_CREDITS_ENABLED",
  "LEAD_CREDITS_DATABASE_READY",
  "LEAD_CREDIT_REFUNDS_ENABLED",
  "LEAD_CREDIT_REFUNDS_DATABASE_READY",
  "AI_PREPAID_CREDITS_ENABLED",
  "AI_PREPAID_CREDITS_DATABASE_READY",
  "CONTRACTOR_AI_CREDIT_SPENDING_ENABLED",
  "CONTRACTOR_AI_CREDIT_SPENDING_DATABASE_READY",
  "UNIVERSAL_AI_CREDIT_FALLBACK_ENABLED",
  "UNIVERSAL_AI_CREDIT_FALLBACK_DATABASE_READY",
  "UNIVERSAL_CREDITS_ENABLED",
  "UNIVERSAL_CREDITS_DATABASE_READY",
  "UNIVERSAL_LEAD_CREDIT_REFUNDS_ENABLED",
  "UNIVERSAL_LEAD_CREDIT_REFUNDS_DATABASE_READY",
  "SUBSCRIPTION_CREDIT_GRANTS_ENABLED",
  "SUBSCRIPTION_CREDIT_GRANTS_DATABASE_READY",
  "UNIVERSAL_CREDIT_PURCHASES_ENABLED",
  "UNIVERSAL_CREDIT_PURCHASES_DATABASE_READY",
  "CONTRACTOR_TRIALS_ENABLED",
  "CONTRACTOR_TRIALS_DATABASE_READY",
  "PROPOSED_SUBSCRIPTIONS_ENABLED",
  "PROPOSED_SUBSCRIPTIONS_DATABASE_READY",
] as const;
const originalValues = new Map(
  flagNames.map((name) => [name, process.env[name]]),
);

async function main() {
  try {
    for (const name of flagNames) delete process.env[name];
    assert.equal(isLeadCreditsEnabled(), false);
    assert.equal(isLeadCreditRefundsEnabled(), false);
    assert.equal(isLeadCreditUnlocksEnabled(), false);
    assert.equal(isAiPrepaidCreditsEnabled(), false);
    assert.equal(isContractorAiCreditSpendingEnabled(), false);
    assert.equal(isUniversalAiCreditFallbackDatabaseReady(), false);
    assert.equal(isUniversalAiCreditFallbackEnabled(), false);
    assert.equal(isUniversalCreditsEnabled(), false);
    assert.equal(isUniversalLeadCreditRefundsDatabaseReady(), false);
    assert.equal(isUniversalLeadCreditRefundsEnabled(), false);
    assert.equal(isSubscriptionCreditGrantsEnabled(), false);
    assert.equal(isUniversalCreditPurchasesEnabled(), false);
    assert.equal(isContractorTrialsEnabled(), false);
    assert.equal(isProposedSubscriptionsEnabled(), false);
    await assert.rejects(
      grantPaidSubscriptionCredits({
        contractorId: "test-contractor",
        planId: "basic-services",
        invoiceId: "invoice-feature-gate-validation",
        leadCredits: 1,
        aiCredits: 1,
        periodEnd: null,
      }),
      /SUBSCRIPTION_CREDIT_GRANTS_DISABLED/,
    );
    await assert.rejects(
      purchaseUniversalCreditBundle({
        contractorId: "test-contractor",
        purchaseId: "checkout-feature-gate-validation",
        totalCredits: 1,
        leadCredits: 1,
        aiCredits: 0,
      }),
      /UNIVERSAL_CREDITS_DISABLED/,
    );

    process.env.LEAD_CREDIT_REFUNDS_ENABLED = "true";
    process.env.LEAD_CREDIT_REFUNDS_DATABASE_READY = "true";
    assert.equal(isLeadCreditRefundsEnabled(), false);
    delete process.env.LEAD_CREDIT_REFUNDS_ENABLED;
    delete process.env.LEAD_CREDIT_REFUNDS_DATABASE_READY;

    process.env.LEAD_CREDITS_ENABLED = "true";
    assert.equal(isLeadCreditsEnabled(), false);
    process.env.LEAD_CREDITS_DATABASE_READY = "true";
    assert.equal(isLeadCreditsEnabled(), true);
    process.env.LEAD_CREDIT_REFUNDS_ENABLED = "true";
    assert.equal(isLeadCreditRefundsEnabled(), false);
    process.env.LEAD_CREDIT_REFUNDS_DATABASE_READY = "true";
    assert.equal(isLeadCreditRefundsEnabled(), true);
    assert.equal(isLeadCreditUnlocksEnabled(), true);
    delete process.env.LEAD_CREDITS_ENABLED;
    assert.equal(isLeadCreditRefundsEnabled(), true);
    assert.equal(isLeadCreditUnlocksEnabled(), false);
    await assert.rejects(
      postLeadCreditEntry({
        contractorId: "test-contractor",
        kind: "refund",
        creditsDelta: 1,
        idempotencyKey: "refund-feature-gate-validation",
      }),
      /LEAD_REFUND_ENTRY_INVALID/,
    );
    process.env.LEAD_CREDITS_ENABLED = "true";
    assert.equal(isAiPrepaidCreditsEnabled(), false);

    process.env.AI_PREPAID_CREDITS_ENABLED = "true";
    assert.equal(isAiPrepaidCreditsEnabled(), false);
    process.env.AI_PREPAID_CREDITS_DATABASE_READY = "true";
    assert.equal(isAiPrepaidCreditsEnabled(), true);
    process.env.CONTRACTOR_AI_CREDIT_SPENDING_ENABLED = "true";
    assert.equal(isContractorAiCreditSpendingEnabled(), false);
    process.env.CONTRACTOR_AI_CREDIT_SPENDING_DATABASE_READY = "true";
    assert.equal(isContractorAiCreditSpendingEnabled(), true);
    process.env.UNIVERSAL_CREDITS_ENABLED = "true";
    assert.equal(isUniversalCreditsEnabled(), false);
    process.env.UNIVERSAL_CREDITS_DATABASE_READY = "true";
    assert.equal(isUniversalCreditsEnabled(), true);
    process.env.UNIVERSAL_AI_CREDIT_FALLBACK_ENABLED = "true";
    assert.equal(isUniversalAiCreditFallbackEnabled(), false);
    process.env.UNIVERSAL_AI_CREDIT_FALLBACK_DATABASE_READY = "true";
    assert.equal(isUniversalAiCreditFallbackDatabaseReady(), true);
    assert.equal(isUniversalAiCreditFallbackEnabled(), true);
    assert.equal(isUniversalLeadCreditRefundsEnabled(), false);
    process.env.UNIVERSAL_LEAD_CREDIT_REFUNDS_ENABLED = "true";
    assert.equal(isUniversalLeadCreditRefundsEnabled(), false);
    process.env.UNIVERSAL_LEAD_CREDIT_REFUNDS_DATABASE_READY = "true";
    assert.equal(isUniversalLeadCreditRefundsDatabaseReady(), true);
    assert.equal(isUniversalLeadCreditRefundsEnabled(), true);
    process.env.UNIVERSAL_CREDIT_PURCHASES_ENABLED = "true";
    process.env.UNIVERSAL_CREDIT_PURCHASES_DATABASE_READY = "true";
    assert.equal(isUniversalCreditPurchasesEnabled(), true);
    process.env.SUBSCRIPTION_CREDIT_GRANTS_ENABLED = "true";
    process.env.SUBSCRIPTION_CREDIT_GRANTS_DATABASE_READY = "true";
    assert.equal(isSubscriptionCreditGrantsEnabled(), true);
    process.env.CONTRACTOR_TRIALS_ENABLED = "true";
    process.env.CONTRACTOR_TRIALS_DATABASE_READY = "true";
    assert.equal(isContractorTrialsEnabled(), true);
    process.env.PROPOSED_SUBSCRIPTIONS_ENABLED = "true";
    process.env.PROPOSED_SUBSCRIPTIONS_DATABASE_READY = "true";
    assert.equal(isProposedSubscriptionsEnabled(), true);
    await Promise.all(
      ["first-account", "second-account"].map((contractorId) =>
        assert.rejects(
          grantContractorCreditAllowance({
            contractorId,
            planId: "basic-services",
            grantId: `introductory-trial:${contractorId}`,
            source: "trial",
            leadCredits: 3_000,
            aiCredits: 500,
          }),
          /TRIAL_BUSINESS_ELIGIBILITY_REVIEW_REQUIRED/,
        ),
      ),
    );
    await assert.rejects(
      grantContractorCreditAllowance({
        contractorId: "existing-subscriber",
        planId: "basic-services",
        grantId: "subscription-invoice:test",
        source: "subscription",
        leadCredits: 0,
        aiCredits: 500,
      }),
      /SUBSCRIPTION_CREDIT_GRANT_AMOUNT_INVALID/,
    );
    await assert.rejects(
      postUniversalCreditEntry({
        contractorId: "test-contractor",
        kind: "purchase",
        creditsDelta: 1,
        idempotencyKey: "universal-purchase-without-reference",
      }),
      /UNIVERSAL_PURCHASE_ENTRY_INVALID/,
    );
    await assert.rejects(
      postUniversalCreditEntry({
        contractorId: "test-contractor",
        kind: "adjustment",
        usageId: "ai-usage-without-purpose",
        creditsDelta: 1,
        idempotencyKey: "universal-ai-adjustment-without-purpose",
      }),
      /UNIVERSAL_AI_ADJUSTMENT_ENTRY_INVALID/,
    );

    delete process.env.LEAD_CREDITS_ENABLED;
    await assert.rejects(
      postLeadCreditEntry({
        contractorId: "test-contractor",
        kind: "purchase",
        creditsDelta: 1,
        idempotencyKey: "test-lead-credit",
      }),
      /LEAD_CREDITS_DISABLED/,
    );
    delete process.env.AI_PREPAID_CREDITS_ENABLED;
    await assert.rejects(
      postAiCreditEntry({
        contractorId: "test-contractor",
        kind: "purchase",
        creditsDelta: 1,
        idempotencyKey: "test-ai-credit",
      }),
      /AI_PREPAID_CREDITS_DISABLED/,
    );
    delete process.env.UNIVERSAL_CREDITS_ENABLED;
    await assert.rejects(
      postUniversalCreditEntry({
        contractorId: "test-contractor",
        kind: "purchase",
        creditsDelta: 1,
        idempotencyKey: "test-universal-credit",
      }),
      /UNIVERSAL_CREDITS_DISABLED/,
    );

    process.env.LEAD_CREDITS_ENABLED = "true";
    await assert.rejects(
      postLeadCreditEntry({
        contractorId: "test-contractor",
        kind: "purchase",
        creditsDelta: -1,
        idempotencyKey: "invalid-lead-purchase",
      }),
      /LEAD_PURCHASE_ENTRY_INVALID/,
    );
    process.env.AI_PREPAID_CREDITS_ENABLED = "true";
    await assert.rejects(
      postAiCreditEntry({
        contractorId: "test-contractor",
        kind: "purchase",
        creditsDelta: -1,
        idempotencyKey: "invalid-ai-purchase",
      }),
      /AI_PURCHASE_ENTRY_INVALID/,
    );
    await assert.rejects(
      postAiCreditEntry({
        contractorId: "test-contractor",
        kind: "refund",
        creditsDelta: 1,
        idempotencyKey: "ai-refund-without-usage",
      }),
      /AI_REFUND_ENTRY_INVALID/,
    );

    console.log("Contractor credit feature-flag tests passed");
  } finally {
    for (const name of flagNames) {
      const value = originalValues.get(name);
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
