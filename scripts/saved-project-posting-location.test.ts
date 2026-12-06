import assert from "node:assert/strict";
import fs from "node:fs";
import {
  resolveSavedProjectPostingLocation,
  SavedProjectPublishValidationError,
} from "../lib/saved-project-publishing";

assert.deepEqual(
  resolveSavedProjectPostingLocation({
    city: "  Ajax ",
    province: " ON ",
    location: "Toronto, ON",
    zipCode: " L1S 7H2 ",
  }),
  { city: "Ajax", province: "ON", zipCode: "L1S 7H2" },
  "explicit city, province, and postal code are retained",
);
assert.deepEqual(
  resolveSavedProjectPostingLocation({ location: " Whitby, ON " }),
  { city: "Whitby", province: "ON", zipCode: null },
  "legacy combined locations remain publishable without becoming postal codes",
);
assert.throws(
  () => resolveSavedProjectPostingLocation({ location: "Whitby" }),
  SavedProjectPublishValidationError,
  "projects without a province are rejected instead of receiving a fake location",
);

const projectPage = fs.readFileSync("app/project/[id]/page.tsx", "utf8");
assert.match(
  projectPage,
  /\/api\/saved-projects\/\$\{encodeURIComponent\(project\.id\)\}\/publish/,
  "project detail uses the canonical saved-project publishing endpoint",
);
assert.match(
  projectPage,
  /confirm\(photoApproval\)/,
  "project detail requires photo-sharing confirmation before publishing",
);
assert.doesNotMatch(
  projectPage,
  /\/api\/saved-projects\/post-to-board/,
  "project detail does not use the legacy posting endpoint",
);

console.log("saved project posting location tests passed");
