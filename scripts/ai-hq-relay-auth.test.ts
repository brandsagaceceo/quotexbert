import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { signAiHqRelayRequest, verifyAiHqRelayRequest } from "../lib/ai-hq-relay-auth";

const key = "fictional-test-key-for-hq-relay-long-enough";
const previous = process.env.AI_HQ_RELAY_SHARED_SECRET;
const now = Date.parse("2026-12-04T10:00:00.000Z");
const nonce = randomUUID();
const timestamp = String(Math.floor(now / 1000) + 300);
const path = "/api/internal/ai-hq/submissions?limit=25";
const signature = signAiHqRelayRequest(key, "GET", path, timestamp, nonce, "");
const request = new Request(`https://example.invalid${path}`, {
  headers: { "x-ai-hq-timestamp": timestamp, "x-ai-hq-nonce": nonce, "x-ai-hq-signature": signature },
});

try {
  process.env.AI_HQ_RELAY_SHARED_SECRET = key;
  const result = verifyAiHqRelayRequest(request, "", now);
  assert.equal(result.authorized, true);
  if (!result.authorized) throw new Error("Expected an authorized fixture");
  assert.equal(result.expiresAt.getTime(), now + 601_000);
  assert.equal(verifyAiHqRelayRequest(request, "", now + 600_999).authorized, true);
  assert.equal(verifyAiHqRelayRequest(request, "", now + 601_000).authorized, false);
  assert.equal(verifyAiHqRelayRequest(request, "tampered", now).authorized, false);
  const changedPath = new Request("https://example.invalid/api/internal/ai-hq/submissions?limit=26", { headers: request.headers });
  assert.equal(verifyAiHqRelayRequest(changedPath, "", now).authorized, false);
  delete process.env.AI_HQ_RELAY_SHARED_SECRET;
  assert.equal(verifyAiHqRelayRequest(request, "", now).authorized, false);
  console.log("AI HQ relay signing and replay-window tests passed");
} finally {
  if (previous === undefined) delete process.env.AI_HQ_RELAY_SHARED_SECRET;
  else process.env.AI_HQ_RELAY_SHARED_SECRET = previous;
}
