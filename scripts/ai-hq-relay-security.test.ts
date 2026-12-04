import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  signAiHqRelayRequest,
  verifyAiHqRelayRequest,
} from "../lib/ai-hq-relay-auth";
import { redactAiHqProjectText } from "../lib/ai-hq-project-text";
import { createAiHqReviewConsentData } from "../lib/ai-hq-review-consent-data";
import { getAiHqReviewRegion } from "../lib/ai-hq-review-region";

const relaySecret = "isolated-test-relay-secret-value-long-enough";

function signedRequest(
  url: string,
  body: string,
  nowMs: number,
): Request {
  const timestamp = String(Math.floor(nowMs / 1000));
  const nonce = randomUUID();
  const parsed = new URL(url);
  const signature = signAiHqRelayRequest(
    relaySecret,
    "GET",
    `${parsed.pathname}${parsed.search}`,
    timestamp,
    nonce,
    body,
  );
  return new Request(url, {
    method: "GET",
    headers: {
      "x-ai-hq-timestamp": timestamp,
      "x-ai-hq-nonce": nonce,
      "x-ai-hq-signature": signature,
    },
  });
}

const previousRelaySecret = process.env.AI_HQ_RELAY_SHARED_SECRET;
process.env.AI_HQ_RELAY_SHARED_SECRET = relaySecret;
try {
  const nowMs = Date.parse("2026-12-04T10:00:00.000Z");
  const url = "https://www.quotexbert.com/api/internal/ai-hq/submissions?limit=25";
  const body = "";
  const request = signedRequest(url, body, nowMs);
  assert.equal(verifyAiHqRelayRequest(request, body, nowMs).authorized, true);
  assert.equal(
    verifyAiHqRelayRequest(request, "tampered", nowMs).authorized,
    false,
  );

  const staleRequest = signedRequest(url, body, nowMs - 301_000);
  assert.equal(
    verifyAiHqRelayRequest(staleRequest, body, nowMs).authorized,
    false,
  );
} finally {
  if (previousRelaySecret === undefined) {
    delete process.env.AI_HQ_RELAY_SHARED_SECRET;
  } else {
    process.env.AI_HQ_RELAY_SHARED_SECRET = previousRelaySecret;
  }
}

const redacted = redactAiHqProjectText(
  "Jane Doe requests tile work at 12 Main Street, Oshawa, ON L1H 1A1. Call 905-555-1234 or jane@example.com.",
  ["Jane Doe"],
);
assert.doesNotMatch(redacted, /Jane Doe|12 Main Street|L1H 1A1|905-555-1234|jane@example\.com/i);
assert.match(redacted, /\[name removed\]/);
assert.match(redacted, /\[address removed\]/);
assert.match(redacted, /\[postal code removed\]/);
assert.match(redacted, /\[phone removed\]/);
assert.match(redacted, /\[email removed\]/);

assert.equal(getAiHqReviewRegion("Oshawa", "ON"), "Durham Region");
assert.equal(getAiHqReviewRegion("Toronto", "Ontario"), "Greater Toronto Area");
assert.equal(getAiHqReviewRegion("Windsor", "ON"), null);
assert.equal(getAiHqReviewRegion("Oshawa", null), null);

const previousConsentFlag = process.env.AI_HQ_REVIEW_CONSENT_ENABLED;
try {
  delete process.env.AI_HQ_REVIEW_CONSENT_ENABLED;
  assert.deepEqual(createAiHqReviewConsentData(false), {});
  assert.throws(() => createAiHqReviewConsentData(true), /not enabled/);

  process.env.AI_HQ_REVIEW_CONSENT_ENABLED = "true";
  const consent = createAiHqReviewConsentData(true);
  assert.ok("aiHqSubmissionId" in consent);
  if (!("aiHqSubmissionId" in consent)) {
    throw new Error("Consented submission metadata was not created.");
  }
  assert.match(consent.aiHqSubmissionId, /^[0-9a-f-]{36}$/i);
  assert.equal(consent.aiHqReviewConsentScope, "ai_hq_opportunity_review");
  assert.ok(consent.aiHqReviewConsentAt instanceof Date);
} finally {
  if (previousConsentFlag === undefined) {
    delete process.env.AI_HQ_REVIEW_CONSENT_ENABLED;
  } else {
    process.env.AI_HQ_REVIEW_CONSENT_ENABLED = previousConsentFlag;
  }
}

console.log("AI HQ relay security tests passed");
