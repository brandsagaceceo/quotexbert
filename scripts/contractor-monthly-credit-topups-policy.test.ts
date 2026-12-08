import assert from "node:assert/strict";
import {
  getMonthlyCreditTopUpNotificationId,
  isAuthorizedMonthlyTopUpInvoice,
  resolveMonthlyCreditTopUp,
} from "../lib/contractor-monthly-credit-topups/policy";
import { isContractorMonthlyCreditTopUpsEnabled } from "../lib/credit-flags";

assert.deepEqual(
  resolveMonthlyCreditTopUp({
    priceCad: 25,
    leadCredits: 1_000,
    aiCredits: 1_500,
  }),
  {
    priceCad: 25,
    totalCredits: 2_500,
    leadCredits: 1_000,
    aiCredits: 1_500,
  },
);
assert.throws(
  () =>
    resolveMonthlyCreditTopUp({
      priceCad: 25,
      leadCredits: 2_400,
      aiCredits: 0,
    }),
  /MONTHLY_TOP_UP_ALLOCATION_INVALID/,
);
assert.throws(
  () =>
    resolveMonthlyCreditTopUp({
      priceCad: 30,
      leadCredits: 0,
      aiCredits: 0,
    }),
  /MONTHLY_TOP_UP_PACKAGE_INVALID/,
);

const validInvoice = {
  currency: "cad",
  amountPaid: 2_825,
  subtotal: 2_500,
  priceCad: 25,
  billingReason: "subscription_cycle",
  paid: true,
};
assert.equal(isAuthorizedMonthlyTopUpInvoice(validInvoice), true);
assert.equal(
  isAuthorizedMonthlyTopUpInvoice({ ...validInvoice, subtotal: 2_400 }),
  false,
);
assert.equal(
  isAuthorizedMonthlyTopUpInvoice({ ...validInvoice, amountPaid: 2_499 }),
  false,
);
assert.equal(
  isAuthorizedMonthlyTopUpInvoice({ ...validInvoice, currency: "usd" }),
  false,
);
assert.equal(
  isAuthorizedMonthlyTopUpInvoice({ ...validInvoice, paid: false }),
  false,
);
assert.equal(
  isAuthorizedMonthlyTopUpInvoice({
    ...validInvoice,
    billingReason: "subscription_update",
  }),
  false,
);
const successNotificationId = getMonthlyCreditTopUpNotificationId(
  "success",
  "in_123",
);
assert.equal(
  getMonthlyCreditTopUpNotificationId("success", "in_123"),
  successNotificationId,
  "Stripe retries resolve to the same success notification key",
);
assert.notEqual(
  getMonthlyCreditTopUpNotificationId("payment-failed", "in_123"),
  successNotificationId,
  "notification categories have separate idempotency keys",
);
assert.notEqual(
  getMonthlyCreditTopUpNotificationId("success", "in_456"),
  successNotificationId,
  "separate billing events have separate notification keys",
);
assert.throws(
  () => getMonthlyCreditTopUpNotificationId("success", ""),
  /MONTHLY_TOP_UP_NOTIFICATION_EVENT_INVALID/,
);
assert.throws(
  () => getMonthlyCreditTopUpNotificationId("success", "invoice/unsafe"),
  /MONTHLY_TOP_UP_NOTIFICATION_EVENT_INVALID/,
);

const flagNames = [
  "CONTRACTOR_MONTHLY_CREDIT_TOPUPS_ENABLED",
  "CONTRACTOR_MONTHLY_CREDIT_TOPUPS_DATABASE_READY",
  "CONTRACTOR_MONTHLY_CREDIT_TOPUPS_TAX_READY",
  "UNIVERSAL_CREDIT_PURCHASES_ENABLED",
  "UNIVERSAL_CREDIT_PURCHASES_DATABASE_READY",
  "UNIVERSAL_CREDITS_ENABLED",
  "UNIVERSAL_CREDITS_DATABASE_READY",
] as const;
const originalFlags = new Map(
  flagNames.map((name) => [name, process.env[name]]),
);
try {
  for (const name of flagNames) process.env[name] = "true";
  assert.equal(isContractorMonthlyCreditTopUpsEnabled(), true);
  delete process.env.CONTRACTOR_MONTHLY_CREDIT_TOPUPS_TAX_READY;
  assert.equal(isContractorMonthlyCreditTopUpsEnabled(), false);
  process.env.CONTRACTOR_MONTHLY_CREDIT_TOPUPS_TAX_READY = "true";
  delete process.env.CONTRACTOR_MONTHLY_CREDIT_TOPUPS_ENABLED;
  assert.equal(isContractorMonthlyCreditTopUpsEnabled(), false);
  process.env.CONTRACTOR_MONTHLY_CREDIT_TOPUPS_ENABLED = "true";
  delete process.env.UNIVERSAL_CREDIT_PURCHASES_DATABASE_READY;
  assert.equal(isContractorMonthlyCreditTopUpsEnabled(), false);
} finally {
  for (const name of flagNames) {
    const original = originalFlags.get(name);
    if (original === undefined) delete process.env[name];
    else process.env[name] = original;
  }
}

console.log("Contractor monthly credit top-up policy tests passed");
