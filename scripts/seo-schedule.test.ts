import assert from "node:assert/strict";
import {
  isSeoWeeklySchedule,
  nextSeoPublicationSlot,
} from "../lib/seo/publication-schedule";

assert.equal(isSeoWeeklySchedule(2), false);
assert.equal(isSeoWeeklySchedule("3"), false);
assert.equal(isSeoWeeklySchedule(5), true);
const tuesday = new Date("2026-04-07T10:00:00Z");
assert.equal(
  nextSeoPublicationSlot(tuesday, 3).toISOString(),
  "2026-04-08T14:00:00.000Z",
);
assert.equal(
  nextSeoPublicationSlot(tuesday, 4).toISOString(),
  "2026-04-07T14:00:00.000Z",
);
assert.equal(
  nextSeoPublicationSlot(new Date("2026-04-10T15:00:00Z"), 5).toISOString(),
  "2026-04-13T14:00:00.000Z",
);
console.log("SEO publication schedule tests passed");
