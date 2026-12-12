import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { handleVoiceInbound, type VoiceInboundConfig } from "../lib/voice-receptionist/inbound";
import { verifyVoiceStreamTicket } from "../lib/voice-receptionist/stream-ticket";
import type { VoiceCallToStore } from "../lib/voice-receptionist/call-storage";

const config: VoiceInboundConfig = {
  accountSid: `AC${"1".repeat(32)}`,
  destinationNumber: "+14165550123",
  signingSecret: "fictional-signing-key-123456789012345",
  signingAlgorithm: "HMAC_SHA256",
  inboundUrl: "https://voice.example.test/inbound",
  consentUrl: "https://voice.example.test/consent",
  streamUrl: "wss://voice.example.test/media",
  streamTicketKey: "a".repeat(64),
  greeting: "Welcome to QuoteXbert.",
  privacyNotice: "Review our privacy notice on the website.",
  maxDurationSeconds: 300,
  maximumCallUsdMicros: 50000,
};
const callSid = `CA${"2".repeat(32)}`;
const reservationId = `voice-budget-${"3".repeat(64)}`;
let currentTime = 1000000;
let reservations = 0;
const callbacks: VoiceCallToStore[] = [];
const dependencies = {
  now: () => currentTime,
  reserve: async (id: string, maximum: number) => {
    assert.equal(id, callSid);
    assert.equal(maximum, config.maximumCallUsdMicros);
    reservations++;
    return reservations === 1
      ? { reserved: true as const, reservationId }
      : { reserved: false as const, reason: "duplicate" as const };
  },
  storeCallback: async (call: VoiceCallToStore) => {
    if (callbacks.some((previous) => previous.callSid === call.callSid)) throw new Error("Duplicate callback");
    callbacks.push(call);
  },
};

function signedRequest(url: string, values: Record<string, string>, secret = config.signingSecret) {
  const form = new URLSearchParams(values);
  const payload = Object.keys(values).sort().reduce((text, key) => text + key + values[key], url);
  const signature = createHmac("sha256", secret).update(payload).digest("base64");
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signature },
    body: form.toString(),
  });
}

async function main() {
  const base = { AccountSid: config.accountSid, CallSid: callSid, To: config.destinationNumber };
  const forbidden = await handleVoiceInbound("inbound", signedRequest(config.inboundUrl, base, "wrong"), config, dependencies);
  assert.equal(forbidden.status, 403);
  assert.equal(reservations, 0);
  const incoming = await handleVoiceInbound("inbound", signedRequest(config.inboundUrl, base), config, dependencies);
  assert.equal(incoming.status, 200);
  const intro = await incoming.text();
  assert.match(intro, /voice to service providers/);
  assert.match(intro, /If you consent/);
  assert.match(intro, /human callback without AI/);
  assert.doesNotMatch(intro, /<Connect>/);
  const action = /action="([^"]+)"/.exec(intro)?.[1];
  assert.ok(action);
  assert.equal(reservations, 1);
  const replay = await handleVoiceInbound("inbound", signedRequest(config.inboundUrl, base), config, dependencies);
  assert.doesNotMatch(await replay.text(), /<Gather/);
  assert.equal(reservations, 2);

  currentTime += 1000;
  const caller = "+14165550123";
  const callbackMenu = await handleVoiceInbound("consent", signedRequest(action, { ...base, From: caller, Digits: "3" }), config, dependencies);
  const callbackBody = await callbackMenu.text();
  assert.match(callbackBody, /If you consent/);
  assert.equal(callbacks.length, 0);
  const callbackAction = /action="([^"]+)"/.exec(callbackBody)?.[1]?.replace(/&amp;/g, "&");
  assert.ok(callbackAction);
  assert.doesNotMatch(callbackAction, /14165550123/);
  const callbackDeclined = await handleVoiceInbound("consent", signedRequest(callbackAction, { ...base, From: caller, Digits: "9" }), config, dependencies);
  assert.doesNotMatch(await callbackDeclined.text(), /request was saved/);
  const changedNumber = await handleVoiceInbound("consent", signedRequest(callbackAction, { ...base, From: "+14165550999", Digits: "1" }), config, dependencies);
  assert.doesNotMatch(await changedNumber.text(), /request was saved/);
  assert.equal(callbacks.length, 0);
  const callback = await handleVoiceInbound("consent", signedRequest(callbackAction, { ...base, From: caller, Digits: "1" }), config, dependencies);
  assert.match(await callback.text(), /request was saved for staff review/);
  assert.equal(callbacks.length, 1);
  assert.equal(callbacks[0]?.callbackNumber, caller);
  assert.equal(callbacks[0]?.callbackConsent, true);
  assert.equal(callbacks[0]?.summary, null);
  assert.equal(callbacks[0]?.humanFollowUpRequested, true);
  const callbackReplay = await handleVoiceInbound("consent", signedRequest(callbackAction, { ...base, From: caller, Digits: "1" }), config, dependencies);
  assert.doesNotMatch(await callbackReplay.text(), /request was saved/);
  assert.equal(callbacks.length, 1);
  const declined = await handleVoiceInbound("consent", signedRequest(action, { ...base, Digits: "9" }), config, dependencies);
  assert.doesNotMatch(await declined.text(), /<Connect>/);
  const accepted = await handleVoiceInbound("consent", signedRequest(action, { ...base, Digits: "2" }), config, dependencies);
  const body = await accepted.text();
  assert.match(body, /<Connect>/);
  assert.match(body, /<Hangup\s*\/>/);
  const ticket = /name="ticket" value="([^"]+)"/.exec(body)?.[1];
  assert.ok(ticket);
  assert.ok(ticket.length + "ticket".length < 500);
  const decoded = verifyVoiceStreamTicket(ticket, config.streamTicketKey, currentTime);
  assert.equal(decoded?.role, "contractor");
  assert.equal(decoded?.callSid, callSid);
  assert.equal(decoded?.deadlineAt, 1300000);
  assert.equal(decoded?.reservationId, reservationId);
  assert.equal(reservations, 2);

  const wrongCall = await handleVoiceInbound("consent", signedRequest(action, { ...base, CallSid: `CA${"4".repeat(32)}`, Digits: "1" }), config, dependencies);
  assert.doesNotMatch(await wrongCall.text(), /<Connect>/);
  const invalidAction = new URL(action);
  invalidAction.searchParams.set("challenge", `${invalidAction.searchParams.get("challenge")}a`);
  const invalid = await handleVoiceInbound("consent", signedRequest(invalidAction.toString(), { ...base, Digits: "1" }), config, dependencies);
  assert.doesNotMatch(await invalid.text(), /<Connect>/);
  currentTime = 1180000;
  const expired = await handleVoiceInbound("consent", signedRequest(action, { ...base, Digits: "1" }), config, dependencies);
  assert.doesNotMatch(await expired.text(), /<Connect>/);
  const tooLarge = new Request(config.inboundUrl, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "x".repeat(8193),
  });
  assert.equal((await handleVoiceInbound("inbound", tooLarge, config, dependencies)).status, 400);
  await assert.rejects(
    handleVoiceInbound("inbound", signedRequest(config.inboundUrl, base), { ...config, streamUrl: "ws://insecure.test" }, dependencies),
    /InvalidVoiceInboundConfiguration/,
  );
  console.log("Voice receptionist signed inbound protocol tests passed.");
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
