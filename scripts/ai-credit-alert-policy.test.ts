import assert from "node:assert/strict";
import { getCrossedAiCreditAlertThresholds } from "@/lib/ai-credit-alert-policy";

assert.deepEqual(getCrossedAiCreditAlertThresholds(1_000, 250), [25]);
assert.deepEqual(getCrossedAiCreditAlertThresholds(1_000, 100), [25, 10]);
assert.deepEqual(getCrossedAiCreditAlertThresholds(1_000, 0), [25, 10, 0]);
assert.deepEqual(getCrossedAiCreditAlertThresholds(1_000, 251), []);
assert.deepEqual(getCrossedAiCreditAlertThresholds(0, 0), []);
assert.deepEqual(getCrossedAiCreditAlertThresholds(1_000, -1), []);
assert.deepEqual(
  getCrossedAiCreditAlertThresholds(
    Number.MAX_SAFE_INTEGER,
    Math.floor(Number.MAX_SAFE_INTEGER / 4),
  ),
  [25],
);

console.log("AI credit alert policy tests passed");
