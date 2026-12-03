import assert from "node:assert/strict";
import {
  allocateLeadCreditDebit,
  getIntroPromotionalLeadCredits,
  getLeadCreditCost,
  getLeadCreditSpendOrder,
  getPromotionalCreditGrantCap,
} from "../lib/lead-credit-policy";

assert.equal(
  getLeadCreditSpendOrder(""),
  null,
  "spend order stays unconfigured until approved",
);
assert.equal(
  getLeadCreditCost("Plumbing", ""),
  null,
  "missing prices fail closed",
);
assert.equal(
  getIntroPromotionalLeadCredits(""),
  null,
  "promotional credits are not granted by default",
);
assert.equal(
  getPromotionalCreditGrantCap(""),
  null,
  "promotional grant cap must be configured",
);

assert.deepEqual(
  allocateLeadCreditDebit(
    { purchased: 5, promotional: 4 },
    6,
    "promotional_first",
  ),
  { purchased: 2, promotional: 4 },
);
assert.deepEqual(
  allocateLeadCreditDebit(
    { purchased: 5, promotional: 4 },
    6,
    "purchased_first",
  ),
  { purchased: 5, promotional: 1 },
);
assert.equal(
  allocateLeadCreditDebit(
    { purchased: 2, promotional: 1 },
    4,
    "promotional_first",
  ),
  null,
  "insufficient balances cannot produce a debit",
);
assert.equal(
  getLeadCreditCost("general-plumbing", JSON.stringify({ Plumbing: 3 })),
  3,
);
assert.equal(
  getLeadCreditCost("unmapped trade", JSON.stringify({ Plumbing: 3 })),
  null,
  "unknown categories do not fall back to the handyman credit price",
);
assert.equal(getIntroPromotionalLeadCredits("0"), 0);
assert.equal(getIntroPromotionalLeadCredits("30"), 30);
assert.equal(getPromotionalCreditGrantCap("30"), 30);

assert.throws(
  () => getLeadCreditSpendOrder("either"),
  /must be promotional_first or purchased_first/,
);
assert.throws(
  () => getLeadCreditCost("Plumbing", JSON.stringify({ Plumbing: 1.5 })),
  /positive whole number/,
);
assert.throws(
  () => getIntroPromotionalLeadCredits("30.5"),
  /positive whole number/,
);
assert.throws(
  () => getPromotionalCreditGrantCap("-1"),
  /positive whole number/,
);

console.log("lead-credit-policy tests passed");
