import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { buildAssistantSystemPrompt } from "../lib/ai-assistant";
import {
  buildReceptionistPrompt,
  readReceptionistDraft,
} from "../lib/voice-receptionist/assistant";
import {
  classifyReceptionistNavigation,
  estimateReceptionistCallMicros,
  parseReceptionistLimits,
  prepareCallSummary,
  prepareCallbackRequest,
} from "../lib/voice-receptionist/receptionist";
import { verifyTwilioFormSignature } from "../lib/voice-receptionist/twilio-adapter";

for (const role of ["homeowner", "contractor"] as const) {
  const prompt = buildReceptionistPrompt(role);
  assert.ok(prompt.startsWith(buildAssistantSystemPrompt(role)));
  assert.match(prompt, /unauthenticated caller/);
  assert.match(prompt, /Do not publish a job, schedule an appointment/);
  assert.match(prompt, /consent before collecting a callback number/);
  assert.match(prompt, /override the earlier JSON-only output instruction/);
  assert.match(prompt, /do not collect callback numbers/);
}
assert.equal(classifyReceptionistNavigation("homeowner", "How do I post a job?").homeownerIntent, "post_job");
assert.equal(classifyReceptionistNavigation("contractor", "open my virtual office").contractorIntent, "office");
assert.throws(() => classifyReceptionistNavigation("homeowner", ""));

const draft = {
  title: "Kitchen renovation", description: "Replace cabinets", category: "Kitchen",
  city: null, province: null, zipCode: null, budget: null, timeline: null, materials: [],
};
const response = { reply: "Review this draft.", followUpQuestions: [], jobDraft: draft };
assert.deepEqual(readReceptionistDraft("homeowner", response), draft);
assert.throws(() => readReceptionistDraft("contractor", response));
assert.throws(() => readReceptionistDraft("homeowner", { reply: "invalid" }));
assert.equal(readReceptionistDraft("homeowner", { ...response, jobDraft: null }), null);

assert.throws(() => prepareCallbackRequest({ callbackNumber: "+14165550123", reason: "Question" }, false));
assert.throws(() => Reflect.apply(prepareCallbackRequest, null, [{ callbackNumber: "+14165550123", reason: "Question" }, "true"]));
assert.throws(() => prepareCallbackRequest({ callbackNumber: "4165550123", reason: "Question" }, true));
assert.throws(() => prepareCallbackRequest({ callbackNumber: "+14165550123", reason: " " }, true));
assert.deepEqual(
  prepareCallbackRequest({ callbackNumber: " +14165550123 ", reason: " Question " }, true),
  { callbackNumber: "+14165550123", reason: "Question" },
);
const summary = { role: "homeowner", durationSeconds: 30, summary: "Planning a kitchen", humanFollowUpRequested: true };
assert.throws(() => prepareCallSummary(summary, false));
assert.throws(() => Reflect.apply(prepareCallSummary, null, [summary, "true"]));
assert.deepEqual(prepareCallSummary(summary, true), summary);
assert.throws(() => prepareCallSummary({ ...summary, durationSeconds: -1 }, true));
assert.throws(() => prepareCallSummary({ ...summary, summary: "" }, true));

assert.deepEqual(
  parseReceptionistLimits({ maxDurationSeconds: 300, monthlyBudgetUsdMicros: 5000000, perMinuteUsdMicros: 20000 }),
  { maxDurationSeconds: 300, monthlyBudgetUsdMicros: 5000000, perMinuteUsdMicros: 20000 },
);
for (const limits of [
  { maxDurationSeconds: 3601, monthlyBudgetUsdMicros: 10, perMinuteUsdMicros: 10 },
  { maxDurationSeconds: 60, monthlyBudgetUsdMicros: 0, perMinuteUsdMicros: 10 },
  { maxDurationSeconds: 60, monthlyBudgetUsdMicros: 10, perMinuteUsdMicros: 1.5 },
]) assert.equal(parseReceptionistLimits(limits), null);
assert.equal(estimateReceptionistCallMicros(61, 100), 102);
assert.equal(estimateReceptionistCallMicros(0, 100), 0);
assert.equal(estimateReceptionistCallMicros(-1, 100), null);
assert.equal(estimateReceptionistCallMicros(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER), null);

const url = "https://example.test/voice?source=call";
const token = "test-token";
const body = new URLSearchParams({ CallSid: "CA123", From: "+14165550123" });
const signature = createHmac("sha1", token).update(`${url}CallSidCA123From+14165550123`).digest("base64");
assert.equal(verifyTwilioFormSignature(url, body, signature, token), true);
assert.equal(verifyTwilioFormSignature(url, body, signature, "wrong-token"), false);
assert.equal(verifyTwilioFormSignature(`${url}&changed=1`, body, signature, token), false);
assert.equal(verifyTwilioFormSignature(url, new URLSearchParams({ CallSid: "CA123", From: "+14165550124" }), signature, token), false);
assert.equal(verifyTwilioFormSignature(url, body, "invalid", token), false);
assert.equal(verifyTwilioFormSignature("http://example.test/voice", body, signature, token), false);
const signature256 = createHmac("sha256", token).update(`${url}CallSidCA123From+14165550123`).digest("base64");
assert.equal(verifyTwilioFormSignature(url, body, signature256, token, "HMAC_SHA256"), true);
assert.equal(verifyTwilioFormSignature(url, body, signature256, token), false);
const repeated = new URLSearchParams("Digits=2&Digits=1&Digits=2");
const repeatedSignature = createHmac("sha1", token).update(`${url}Digits1Digits2`).digest("base64");
assert.equal(verifyTwilioFormSignature(url, repeated, repeatedSignature, token), true);
console.log("Voice receptionist offline foundation tests passed.");
