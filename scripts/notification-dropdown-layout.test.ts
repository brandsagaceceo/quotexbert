import assert from "node:assert/strict";
import { getNotificationDropdownLayout } from "../lib/notifications/dropdown-layout";

const narrowMobileLayout = getNotificationDropdownLayout({
  buttonRect: { right: 310, bottom: 56 },
  viewportWidth: 320,
  viewportHeight: 320,
});

assert.equal(narrowMobileLayout.left, 8);
assert.equal(narrowMobileLayout.width, 304);
assert.ok(narrowMobileLayout.left + narrowMobileLayout.width <= 312);
assert.ok(narrowMobileLayout.top + narrowMobileLayout.maxHeight <= 236);

const desktopLayout = getNotificationDropdownLayout({
  buttonRect: { right: 1000, bottom: 72 },
  viewportWidth: 1024,
  viewportHeight: 768,
});

assert.equal(desktopLayout.width, 384);
assert.equal(desktopLayout.left, 616);
assert.ok(desktopLayout.top + desktopLayout.maxHeight <= 752);

console.log("Notification dropdown layout tests passed");
