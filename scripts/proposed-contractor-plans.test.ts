import assert from "node:assert/strict";
import { CATEGORY_GROUPS } from "../lib/categories";
import {
  getProposedPlanCategoryIds,
  hasExactProposedTrialDuration,
  PROPOSED_CONTRACTOR_PLANS,
  PROPOSED_TRIAL,
  PROPOSED_UNIVERSAL_CREDIT_PACKAGES,
  QUOTEXBERT_CREDITS_PER_CAD,
} from "../lib/proposed-contractor-plans";

assert.equal(PROPOSED_CONTRACTOR_PLANS.length, 11);
assert.deepEqual(
  PROPOSED_CONTRACTOR_PLANS.map((plan) => [
    plan.monthlyPriceCad,
    plan.monthlyLeadCredits,
    plan.monthlyAiCredits,
  ]),
  [
    [79, 10_000, 500],
    [99, 12_500, 750],
    [149, 19_000, 1_000],
    [199, 25_000, 1_250],
    [249, 31_500, 1_500],
    [299, 37_500, 1_750],
    [349, 44_000, 2_000],
    [399, 50_000, 2_500],
    [499, 62_500, 3_000],
    [599, 75_000, 3_500],
    [799, 100_000, 4_500],
  ],
);

const categoryGroupIds = new Set(CATEGORY_GROUPS.map((group) => group.id));
for (const plan of PROPOSED_CONTRACTOR_PLANS) {
  assert.ok(plan.categoryGroupIds.length > 0, `${plan.id} maps to existing trade taxonomy`);
  for (const groupId of plan.categoryGroupIds) {
    assert.ok(categoryGroupIds.has(groupId), `${plan.id} references known group ${groupId}`);
  }
  assert.ok(
    getProposedPlanCategoryIds(plan.id).length > 0,
    `${plan.id} resolves to existing detailed trade IDs`,
  );
}

assert.deepEqual(PROPOSED_TRIAL, {
  durationDays: 7,
  leadCredits: 3_000,
  aiCredits: 500,
});
assert.deepEqual(
  PROPOSED_UNIVERSAL_CREDIT_PACKAGES.map((pack) => [pack.priceCad, pack.credits]),
  [
    [25, 2_500],
    [50, 5_000],
    [100, 10_000],
    [250, 25_000],
    [500, 50_000],
  ],
);
assert.equal(QUOTEXBERT_CREDITS_PER_CAD, 100);
assert.equal(hasExactProposedTrialDuration(1_000, 1_000 + 7 * 86400), true);
assert.equal(hasExactProposedTrialDuration(1_000, 1_000 + 6 * 86400), false);
assert.equal(hasExactProposedTrialDuration(1_000, 1_000 + 8 * 86400), false);

console.log("Proposed contractor plan configuration tests passed");
