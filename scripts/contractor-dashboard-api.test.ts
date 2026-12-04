import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const dashboard = fs.readFileSync(
  path.join(process.cwd(), "app", "contractor", "dashboard", "page.tsx"),
  "utf8",
);

assert.match(dashboard, /fetch\("\/api\/contractors\/profile"\)/);
assert.match(dashboard, /setContractorProfile\(profileData\.profile \?\? null\)/);
assert.match(dashboard, /fetch\("\/api\/jobs"\)/);
assert.match(dashboard, /fetch\("\/api\/notifications"\)/);
assert.doesNotMatch(dashboard, /\/api\/contractors\/\$\{authUser/);
assert.match(dashboard, /finally\s*\{\s*setLoading\(false\);/);

console.log("contractor-dashboard API tests passed");
