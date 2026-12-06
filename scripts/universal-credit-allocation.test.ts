import assert from "node:assert/strict";
import {
  getUniversalCreditBalanceUpdate,
  getUniversalCreditRefundPurpose,
} from "../lib/universal-credit-allocation";

assert.deepEqual(
  getUniversalCreditBalanceUpdate("lead", -7),
  {
    where: { leadBalanceCredits: { gte: 7 } },
    data: { leadBalanceCredits: { increment: -7 } },
  },
  "lead spending is guarded against and deducted from the lead allocation",
);

assert.deepEqual(
  getUniversalCreditBalanceUpdate("ai", -3),
  {
    where: { aiBalanceCredits: { gte: 3 } },
    data: { aiBalanceCredits: { increment: -3 } },
  },
  "AI spending is guarded against and deducted from the AI allocation",
);

assert.deepEqual(
  getUniversalCreditBalanceUpdate("lead", 7),
  {
    where: {},
    data: { leadBalanceCredits: { increment: 7 } },
  },
  "lead refunds and grants cannot modify the AI allocation",
);

assert.deepEqual(
  getUniversalCreditBalanceUpdate("ai", 3),
  {
    where: {},
    data: { aiBalanceCredits: { increment: 3 } },
  },
  "AI refunds and grants cannot modify the lead allocation",
);

assert.equal(
  getUniversalCreditRefundPurpose("lead_unlock", "lead"),
  "lead",
  "lead unlock refunds restore the lead allocation",
);
assert.equal(
  getUniversalCreditRefundPurpose("ai_usage", "ai"),
  "ai",
  "AI usage refunds restore the AI allocation",
);
assert.throws(
  () => getUniversalCreditRefundPurpose("lead_unlock", "ai"),
  /UNIVERSAL_REFUND_PURPOSE_MISMATCH/,
  "a refund cannot restore credits to a different allocation",
);

console.log("Universal credit allocation tests passed");
