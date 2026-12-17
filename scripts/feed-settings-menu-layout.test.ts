import assert from "node:assert/strict";
import test from "node:test";
import { getFeedSettingsMenuLayout } from "../lib/inspiration/feed-settings-menu-layout";

test("places the settings menu above the trigger when the bottom navigation blocks it", () => {
  assert.deepEqual(
    getFeedSettingsMenuLayout({
      triggerTop: 140,
      triggerBottom: 184,
      viewportHeight: 320,
      bottomBoundary: 275,
      menuHeight: 401,
    }),
    { placement: "above", maxHeight: 124 },
  );
});

test("keeps the settings menu below the trigger when there is enough room", () => {
  assert.deepEqual(
    getFeedSettingsMenuLayout({
      triggerTop: 140,
      triggerBottom: 184,
      viewportHeight: 800,
      bottomBoundary: 755,
      menuHeight: 401,
    }),
    { placement: "below", maxHeight: 555 },
  );
});
