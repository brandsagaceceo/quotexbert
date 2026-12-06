import assert from "node:assert/strict";
import { getUnifiedCreditBalance } from "../lib/credit-balance";

assert.deepEqual(
  getUnifiedCreditBalance({ lead: 125, ai: 75 }),
  {
    totalCredits: 200,
    leadCredits: 125,
    aiCredits: 75,
    universalCredits: 0,
  },
  "restricted lead and AI balances contribute to one displayed total",
);

assert.deepEqual(
  getUnifiedCreditBalance({ lead: 125, ai: 75, universal: 50 }),
  {
    totalCredits: 250,
    leadCredits: 125,
    aiCredits: 75,
    universalCredits: 50,
  },
  "universal credits are counted once in the customer-facing total",
);

assert.equal(
  getUnifiedCreditBalance({ lead: 125, ai: null }),
  null,
  "an incomplete source set must not show a partial total",
);

assert.throws(
  () => getUnifiedCreditBalance({ lead: -1, ai: 0 }),
  /CREDIT_BALANCE_INVALID/,
);
assert.throws(
  () => getUnifiedCreditBalance({ lead: Number.MAX_SAFE_INTEGER, ai: 1 }),
  /CREDIT_BALANCE_TOTAL_INVALID/,
);

console.log("Unified credit balance tests passed");
