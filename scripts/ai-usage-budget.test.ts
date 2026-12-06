import assert from "node:assert/strict";
import fs from "node:fs";
import {
  getGlobalAiDailyRequestLimit,
  reserveGlobalAiRequest,
} from "../lib/ai-usage-budget";

const originalLimit = process.env.AI_GLOBAL_DAILY_REQUEST_LIMIT;
const visualizerGenerateRoute = fs.readFileSync(
  "app/api/visualizer/generate/route.ts",
  "utf8",
);
const visualizerUsageRoute = fs.readFileSync(
  "app/api/visualizer/usage/route.ts",
  "utf8",
);

assert.match(
  visualizerGenerateRoute,
  /reserveGlobalAiRequest\("visualizer"\)/,
  "visualizer generation must use the shared global AI budget",
);
assert.match(
  visualizerGenerateRoute,
  /monthlyGenerationsUsed:\s*\{\s*lt:\s*subscription\.freeMonthlyLimit/,
  "free visualizer usage must be reserved atomically against the configured limit",
);
assert.match(
  visualizerGenerateRoute,
  /userId = homeownerId/,
  "visualizer records must use the database user ID",
);
assert.match(
  visualizerUsageRoute,
  /resolveAuthUser\(\)/,
  "visualizer usage lookup must resolve the database user ID",
);

async function run() {
  delete process.env.AI_GLOBAL_DAILY_REQUEST_LIMIT;
  assert.equal(getGlobalAiDailyRequestLimit(), null);
  assert.equal(
    await reserveGlobalAiRequest("homeowner_assistant"),
    false,
    "missing global budget configuration must deny inference",
  );
  assert.equal(
    await reserveGlobalAiRequest("visualizer"),
    false,
    "visualizer inference must also fail closed without a global budget",
  );

  for (const invalidLimit of ["0", "-1", "1.5", " 4", "4 ", "not-a-number"]) {
    process.env.AI_GLOBAL_DAILY_REQUEST_LIMIT = invalidLimit;
    assert.equal(getGlobalAiDailyRequestLimit(), null, `${invalidLimit} must be rejected`);
  }

  process.env.AI_GLOBAL_DAILY_REQUEST_LIMIT = "12";
  assert.equal(getGlobalAiDailyRequestLimit(), 12);

  console.log("ai-usage-budget tests passed");
}

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    if (originalLimit === undefined) delete process.env.AI_GLOBAL_DAILY_REQUEST_LIMIT;
    else process.env.AI_GLOBAL_DAILY_REQUEST_LIMIT = originalLimit;
  });
