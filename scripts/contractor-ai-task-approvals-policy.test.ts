import assert from "node:assert/strict";
import {
  parseEstimateOutput,
  planEstimateFunding,
} from "../lib/contractor-ai-task-approvals/policy";

assert.deepEqual(
  planEstimateFunding(500, 700, 0, false),
  { aiWalletCredits: 500, purchasedUniversalCredits: 0 },
  "AI-wallet credits fund the task first",
);
assert.deepEqual(
  planEstimateFunding(500, 200, 400, true),
  { aiWalletCredits: 200, purchasedUniversalCredits: 300 },
  "purchased universal credits are used only for the remaining approved amount",
);
assert.equal(
  planEstimateFunding(500, 200, 400, false),
  null,
  "purchased credits do not fund a task without explicit fallback consent",
);
assert.equal(
  planEstimateFunding(500, 200, 100, true),
  null,
  "insufficient eligible balances cannot produce an approval quote",
);
assert.deepEqual(
  parseEstimateOutput({
    scope: "  Labor only  ",
    estimatedLaborHours: 4,
    confidence: 0.8,
    materials: [],
  }, new Set()),
  {
    scope: "Labor only",
    estimatedLaborHours: 4,
    confidence: 0.8,
    materials: [],
  },
  "labor estimates remain valid without a configured material catalog",
);
assert.deepEqual(
  parseEstimateOutput(
    {
      scope: "Work",
      estimatedLaborHours: 4,
      confidence: 0.8,
      materials: [{ rateId: "rate-1", quantity: 2.5 }],
    },
    new Set(["rate-1"]),
  )?.materials,
  [{ rateId: "rate-1", quantity: 2.5 }],
  "only configured material rate IDs can be selected",
);
assert.equal(
  parseEstimateOutput(
    {
      scope: "Work",
      estimatedLaborHours: 4,
      confidence: 0.8,
      materials: [{ rateId: "unconfigured", quantity: 1 }],
    },
    new Set(["rate-1"]),
  ),
  null,
  "an unconfigured material cannot enter an estimate",
);
assert.equal(
  parseEstimateOutput(
    {
      scope: "labor",
      estimatedLaborHours: 0,
      confidence: 1,
      materials: [],
    },
    new Set(),
  ),
  null,
  "invalid estimates cannot be saved as drafts",
);

console.log("Contractor AI task approval policy tests passed");
