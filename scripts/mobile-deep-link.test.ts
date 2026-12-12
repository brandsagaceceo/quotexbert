import assert from "node:assert/strict";
import { mobileDeepLinkPath } from "../lib/mobile-deep-link";

assert.equal(mobileDeepLinkPath("https://www.quotexbert.com/messages"), "/messages");
assert.equal(mobileDeepLinkPath("https://www.quotexbert.com/contractor/jobs"), "/contractor/jobs");
assert.equal(mobileDeepLinkPath("https://www.quotexbert.com/feed"), "/feed");
for (const path of [
  "/contractor/settings",
  "/homeowner/estimates",
  "/homeowner/jobs",
  "/homeowner/quotes",
  "/homeowner/saved-projects",
]) assert.equal(mobileDeepLinkPath(`https://www.quotexbert.com${path}`), path);
for (const value of [
  "http://www.quotexbert.com/messages",
  "https://www.quotexbert.com.attacker.test/messages",
  "https://attacker.test/messages",
  "https://user@www.quotexbert.com/messages",
  "https://www.quotexbert.com:444/messages",
  "https://www.quotexbert.com/messages?redirect=https://attacker.test",
  "https://www.quotexbert.com/messages#fragment",
  "https://www.quotexbert.com/homeowner/quotes?redirect=https://attacker.test",
  "https://www.quotexbert.com/homeowner/quotes/private",
  "https://www.quotexbert.com/customer-project-completion",
  "https://www.quotexbert.com/api/user",
  "not a url",
]) assert.equal(mobileDeepLinkPath(value), null);
console.log("Mobile deep-link allowlist tests passed.");
