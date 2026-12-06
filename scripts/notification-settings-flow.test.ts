import assert from "node:assert/strict";
import fs from "node:fs";

const settingsRoute = fs.readFileSync(
  "app/api/notifications/settings/route.ts",
  "utf8",
);
const notificationsPage = fs.readFileSync("app/notifications/page.tsx", "utf8");

assert.match(settingsRoute, /resolveAuthUser\(\)/);
assert.equal(
  (settingsRoute.match(/userId !== authResult\.user\.dbUserId/g) || []).length,
  2,
  "both reading and updating preferences verify the requested user against the session",
);
assert.doesNotMatch(
  settingsRoute,
  /SAFE_DEFAULTS/,
  "database failures are not returned as successful default preferences",
);
assert.match(
  notificationsPage,
  /if \(!res\.ok \|\| data\.error\)/,
  "the preferences UI checks failed HTTP responses",
);
assert.match(
  notificationsPage,
  /setPrefs\(previousPrefs\)/,
  "a failed save restores the last confirmed settings",
);
assert.match(
  notificationsPage,
  /role="alert"/,
  "preference failures are visible to the user",
);

console.log("notification settings flow tests passed");
