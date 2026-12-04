import assert from "node:assert/strict";
import {
  getLeadCreditPackage,
  parseLeadCreditPackageCatalog,
} from "../lib/lead-credit-packages";
import { isBillingFeatureEnabled } from "../lib/billing-feature-flags";
import { classifyContractorSubscriptionHistory } from "../lib/contractor-subscription-history";

const catalog = parseLeadCreditPackageCatalog(
  JSON.stringify({
    small: { priceId: "price_small123", credits: 10 },
  }),
);
assert.deepEqual(catalog.small, {
  id: "small",
  priceId: "price_small123",
  credits: 10,
});
assert.equal(getLeadCreditPackage("missing", JSON.stringify({})), null);
assert.deepEqual(parseLeadCreditPackageCatalog(undefined), {});
assert.throws(
  () =>
    parseLeadCreditPackageCatalog(
      JSON.stringify({
        first: { priceId: "price_same123", credits: 10 },
        second: { priceId: "price_same123", credits: 20 },
      }),
    ),
  /cannot be assigned to multiple credit packages/,
);
assert.throws(
  () =>
    parseLeadCreditPackageCatalog(
      JSON.stringify({ invalid: { priceId: "price_invalid", credits: 1.5 } }),
    ),
  /positive whole number/,
);

assert.equal(
  isBillingFeatureEnabled("LEAD_CREDIT_PURCHASES", {
    NODE_ENV: "production",
    LEAD_CREDIT_PURCHASES_ENABLED: "true",
  }),
  false,
  "production purchases require a second explicit approval flag",
);
assert.equal(
  isBillingFeatureEnabled("LEAD_CREDIT_PURCHASES", {
    NODE_ENV: "production",
    LEAD_CREDIT_PURCHASES_ENABLED: "true",
    LEAD_CREDIT_PURCHASES_LIVE_APPROVED: "true",
  }),
  true,
);
assert.equal(
  isBillingFeatureEnabled("LEAD_CREDIT_PURCHASES", {
    NODE_ENV: "production",
    LEAD_CREDIT_PURCHASES_LIVE_APPROVED: "true",
  }),
  false,
);

const freshHistory = classifyContractorSubscriptionHistory([], null);
assert.equal(freshHistory.hasLegacyHistory, false);
assert.equal(freshHistory.hasAnyHistory, false);
const perTradeHistory = classifyContractorSubscriptionHistory(
  [{ billingModel: "per_trade", category: "Plumbing", status: "active" }],
  { stripeSubscriptionId: null, subscriptionStatus: null },
);
assert.equal(perTradeHistory.hasLegacyHistory, false);
assert.equal(perTradeHistory.hasAnyHistory, true);
const legacyHistory = classifyContractorSubscriptionHistory(
  [{ billingModel: "legacy", category: "Plumbing", status: "active" }],
  { stripeSubscriptionId: null, subscriptionStatus: null },
);
assert.equal(legacyHistory.hasLegacyHistory, true);

console.log("lead-credit-packages and billing-gate tests passed");
