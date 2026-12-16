import assert from "node:assert/strict";
import test from "node:test";
import {
  getInspirationFeedExitPath,
  isInspirationFeedPath,
} from "../lib/inspiration/feed-navigation";

test("the Inspiration Feed and its nested routes are recognized", () => {
  assert.equal(isInspirationFeedPath("/feed"), true);
  assert.equal(isInspirationFeedPath("/feed/some-post"), true);
  assert.equal(isInspirationFeedPath("/profile"), false);
});

test("feed exit returns to a safe previous site section", () => {
  assert.equal(
    getInspirationFeedExitPath("/contractor/dashboard?tab=projects#active"),
    "/contractor/dashboard?tab=projects#active",
  );
  assert.equal(getInspirationFeedExitPath("/feed"), "/");
  assert.equal(getInspirationFeedExitPath("/feed/blocked"), "/");
  assert.equal(getInspirationFeedExitPath("//example.com"), "/");
  assert.equal(getInspirationFeedExitPath("javascript:alert(1)"), "/");
  assert.equal(getInspirationFeedExitPath(null), "/");
});
