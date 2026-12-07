import assert from "node:assert/strict";
import { resolvePaidSubscriptionCreditGrant } from "../lib/proposed-subscription-credit-grants";

const invoice = {
  id: "in_test_paid",
  status: "paid",
  amountPaidCents: 7_900,
  currency: "cad",
  billingReason: "subscription_cycle",
  periodEnd: 1_800_000_000,
};
const metadata = {
  contractorId: "contractor_test",
  qxbProposedPlanId: "basic-services",
};

assert.deepEqual(
  resolvePaidSubscriptionCreditGrant(invoice, metadata),
  {
    contractorId: "contractor_test",
    planId: "basic-services",
    invoiceId: "in_test_paid",
    periodEnd: new Date(1_800_000_000_000),
    leadCredits: 10_000,
    aiCredits: 500,
  },
  "paid CAD invoices grant only the allowances attached to the signed Stripe subscription metadata",
);
assert.equal(
  resolvePaidSubscriptionCreditGrant({ ...invoice, status: "open" }, metadata),
  null,
  "unpaid invoices do not grant subscription credits",
);
assert.equal(
  resolvePaidSubscriptionCreditGrant(
    { ...invoice, amountPaidCents: 0 },
    metadata,
  ),
  null,
  "zero-value invoices do not grant monthly credits",
);
assert.equal(
  resolvePaidSubscriptionCreditGrant(
    { ...invoice, amountPaidCents: 1_000 },
    metadata,
  ),
  null,
  "a partial invoice payment below the proposed monthly plan price does not grant monthly credits",
);
assert.equal(
  resolvePaidSubscriptionCreditGrant({ ...invoice, currency: "usd" }, metadata),
  null,
  "non-CAD invoices do not grant these CAD subscription allowances",
);
assert.equal(
  resolvePaidSubscriptionCreditGrant(
    { ...invoice, billingReason: "subscription_update" },
    metadata,
  ),
  null,
  "subscription update and proration invoices do not grant recurring allowances",
);
assert.deepEqual(
  resolvePaidSubscriptionCreditGrant(
    { ...invoice, billingReason: "subscription_create" },
    metadata,
  ),
  resolvePaidSubscriptionCreditGrant(invoice, metadata),
  "the first paid subscription invoice can grant its included allowances",
);
assert.equal(
  resolvePaidSubscriptionCreditGrant(
    { ...invoice, periodEnd: Number.MAX_SAFE_INTEGER },
    metadata,
  )?.periodEnd,
  null,
  "an out-of-range Stripe period end does not create an invalid date",
);
assert.equal(
  resolvePaidSubscriptionCreditGrant(invoice, {
    ...metadata,
    qxbProposedPlanId: "legacy",
  }),
  null,
  "legacy subscription metadata does not receive proposed-plan grants",
);

console.log("Proposed subscription credit grant tests passed");
