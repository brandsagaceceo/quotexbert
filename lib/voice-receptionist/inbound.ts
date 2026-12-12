import twilio from "twilio";
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  createVoiceConsentChallenge, createVoiceStreamTicket, verifyVoiceConsentChallenge,
} from "@/lib/voice-receptionist/stream-ticket";
import { verifyTwilioFormSignature } from "@/lib/voice-receptionist/twilio-adapter";
import type { VoiceCallToStore } from "@/lib/voice-receptionist/call-storage";

export interface VoiceInboundConfig {
  accountSid: string;
  destinationNumber: string;
  signingSecret: string;
  signingAlgorithm: "HMAC_SHA1" | "HMAC_SHA256";
  inboundUrl: string;
  consentUrl: string;
  streamUrl: string;
  streamTicketKey: string;
  greeting: string;
  privacyNotice: string;
  maxDurationSeconds: number;
  maximumCallUsdMicros: number;
}

export interface VoiceInboundDependencies {
  now: () => number;
  reserve: (callSid: string, maximumUsdMicros: number) => Promise<
    { reserved: true; reservationId: string } |
    { reserved: false; reason: "duplicate" | "budget" }
  >;
  storeCallback?: (call: VoiceCallToStore) => Promise<unknown>;
}

function validUrl(value: string, protocol: "https:" | "wss:"): boolean {
  try {
    const url = new URL(value);
    return url.protocol === protocol && !url.username && !url.password && !url.hash && !url.search;
  } catch {
    return false;
  }
}

function validateConfig(config: VoiceInboundConfig): void {
  if (
    !/^AC[a-fA-F0-9]{32}$/.test(config.accountSid) ||
    !/^\+[1-9]\d{7,14}$/.test(config.destinationNumber) ||
    config.signingSecret.length < 32 || config.signingSecret.length > 256 ||
    (config.signingAlgorithm !== "HMAC_SHA1" && config.signingAlgorithm !== "HMAC_SHA256") ||
    !validUrl(config.inboundUrl, "https:") || !validUrl(config.consentUrl, "https:") ||
    config.inboundUrl === config.consentUrl || !validUrl(config.streamUrl, "wss:") ||
    !/^[a-f0-9]{64}$/i.test(config.streamTicketKey) ||
    !config.greeting.trim() || config.greeting.length > 300 ||
    !config.privacyNotice.trim() || config.privacyNotice.length > 1000 ||
    !Number.isSafeInteger(config.maxDurationSeconds) ||
    config.maxDurationSeconds < 1 || config.maxDurationSeconds > 3600 ||
    !Number.isSafeInteger(config.maximumCallUsdMicros) || config.maximumCallUsdMicros <= 0
  ) throw new Error("InvalidVoiceInboundConfiguration");
}

async function readForm(request: Request): Promise<URLSearchParams | null> {
  if (request.method !== "POST" ||
      !/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(request.headers.get("content-type") || "") ||
      !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 8192) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
  return new URLSearchParams(text);
}

function one(form: URLSearchParams, name: string): string | null {
  const values = form.getAll(name);
  return values.length === 1 ? values[0] ?? null : null;
}

function callbackNumberHash(number: string, key: string): string {
  return createHmac("sha256", Buffer.from(key, "hex"))
    .update("quotexbert-voice-callback-number-v1.")
    .update(number)
    .digest("base64url");
}

function matchesCallbackNumber(number: string, hash: string, key: string): boolean {
  if (!/^\+[1-9]\d{7,14}$/.test(number) || !/^[A-Za-z0-9_-]{43}$/.test(hash)) return false;
  const supplied = Buffer.from(hash, "base64url");
  const expected = Buffer.from(callbackNumberHash(number, key), "base64url");
  return supplied.length === expected.length &&
    supplied.toString("base64url") === hash && timingSafeEqual(supplied, expected);
}

function xml(response: InstanceType<typeof twilio.twiml.VoiceResponse>): Response {
  return new Response(response.toString(), {
    status: 200,
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function unavailable(): Response {
  const response = new twilio.twiml.VoiceResponse();
  response.say("The receptionist is unavailable. Please use the Contact page on the QuoteXbert website.");
  response.hangup();
  return xml(response);
}

/**
 * Inbound protocol handling only. No public webhook is connected to this
 * function; the future host must keep it disabled until the spend bound,
 * call deadline, stream authentication and provider behavior are verified.
 */
export async function handleVoiceInbound(
  stage: "inbound" | "consent",
  request: Request,
  config: VoiceInboundConfig,
  dependencies: VoiceInboundDependencies,
): Promise<Response> {
  validateConfig(config);
  const form = await readForm(request);
  if (!form) return new Response("Invalid request", { status: 400 });
  const signature = request.headers.get("x-twilio-signature") || "";
  const receivedUrl = new URL(request.url);
  let challengeToken: string | null = null;
  let callbackHash: string | null = null;
  let trustedUrl = config.inboundUrl;
  if (stage === "consent") {
    challengeToken = one(receivedUrl.searchParams, "challenge");
    callbackHash = one(receivedUrl.searchParams, "callback");
    const parameterCount = Array.from(receivedUrl.searchParams.keys()).length;
    if (!challengeToken || (parameterCount !== 1 && !(parameterCount === 2 && callbackHash))) {
      return new Response("Forbidden", { status: 403 });
    }
    const url = new URL(config.consentUrl);
    url.searchParams.set("challenge", challengeToken);
    if (callbackHash) url.searchParams.set("callback", callbackHash);
    trustedUrl = url.toString();
  } else if (Array.from(receivedUrl.searchParams.keys()).length !== 0) {
    return new Response("Forbidden", { status: 403 });
  }
  if (!verifyTwilioFormSignature(trustedUrl, form, signature, config.signingSecret, config.signingAlgorithm)) {
    return new Response("Forbidden", { status: 403 });
  }
  const callSid = one(form, "CallSid");
  if (
    one(form, "AccountSid") !== config.accountSid ||
    one(form, "To") !== config.destinationNumber ||
    !callSid || !/^CA[a-fA-F0-9]{32}$/.test(callSid)
  ) return new Response("Forbidden", { status: 403 });

  if (stage === "inbound") {
    const issuedAt = dependencies.now();
    const deadlineAt = issuedAt + config.maxDurationSeconds * 1000;
    if (!Number.isSafeInteger(issuedAt) || issuedAt < 0 || !Number.isSafeInteger(deadlineAt)) return unavailable();
    let reservation: Awaited<ReturnType<VoiceInboundDependencies["reserve"]>>;
    try {
      reservation = await dependencies.reserve(callSid, config.maximumCallUsdMicros);
    } catch (error) {
      console.error("[VOICE_GATEWAY] Reservation failed", error instanceof Error ? error.name : "Error");
      return unavailable();
    }
    if (!reservation.reserved) return unavailable();
    const challenge = createVoiceConsentChallenge({
      callSid, reservationId: reservation.reservationId, issuedAt, deadlineAt,
    }, config.streamTicketKey);
    const consentUrl = new URL(config.consentUrl);
    consentUrl.searchParams.set("challenge", challenge);
    const response = new twilio.twiml.VoiceResponse();
    const gather = response.gather({
      input: ["dtmf"], numDigits: 1, method: "POST",
      action: consentUrl.toString(), timeout: 10,
    });
    gather.say(config.greeting);
    gather.say(config.privacyNotice);
    gather.say("This AI service sends your voice to service providers for processing. If you consent, press 1 for homeowner or 2 for contractor.");
    if (dependencies.storeCallback) gather.say("To request a human callback without AI, press 3.");
    gather.say("Otherwise, hang up.");
    response.say("No consent was received. Goodbye.");
    response.hangup();
    return xml(response);
  }

  const digit = one(form, "Digits");
  const issuedAt = dependencies.now();
  const challenge = challengeToken && verifyVoiceConsentChallenge(challengeToken, config.streamTicketKey, issuedAt);
  if (!challengeToken || !challenge || challenge.callSid !== callSid) return unavailable();
  if (callbackHash) {
    const caller = one(form, "From");
    if (!dependencies.storeCallback || !caller || !matchesCallbackNumber(caller, callbackHash, config.streamTicketKey) ||
        (digit !== "1" && digit !== "2")) return unavailable();
    const consentAt = new Date(issuedAt);
    try {
      await dependencies.storeCallback({
        callSid, role: digit === "1" ? "homeowner" : "contractor",
        startedAt: new Date(challenge.issuedAt), endedAt: consentAt,
        estimatedCostUsdMicros: null,
        recordConsent: true, recordConsentAt: consentAt,
        summaryConsent: false, summaryConsentAt: null, summary: null,
        callbackConsent: true, callbackConsentAt: consentAt,
        callbackNumber: caller, callbackReason: "Requested a human callback",
        humanFollowUpRequested: true,
      });
    } catch (error) {
      console.error("[VOICE_GATEWAY] Callback request could not be saved", error instanceof Error ? error.name : "Error");
      return unavailable();
    }
    const response = new twilio.twiml.VoiceResponse();
    response.say("Your callback request was saved for staff review. We cannot promise a response time. Goodbye.");
    response.hangup();
    return xml(response);
  }
  if (digit === "3" && dependencies.storeCallback) {
    const caller = one(form, "From");
    if (!caller || !/^\+[1-9]\d{7,14}$/.test(caller)) return unavailable();
    const callbackUrl = new URL(config.consentUrl);
    callbackUrl.searchParams.set("challenge", challengeToken);
    callbackUrl.searchParams.set("callback", callbackNumberHash(caller, config.streamTicketKey));
    const response = new twilio.twiml.VoiceResponse();
    const gather = response.gather({ input: ["dtmf"], numDigits: 1, method: "POST", action: callbackUrl.toString(), timeout: 10 });
    gather.say("We will store your incoming phone number and this callback request for staff review. No call summary will be saved. If you consent, press 1 for homeowner or 2 for contractor. Otherwise, hang up.");
    response.say("No callback consent was received. Goodbye.");
    response.hangup();
    return xml(response);
  }
  if (digit !== "1" && digit !== "2") return unavailable();
  const ticket = createVoiceStreamTicket({
    callSid,
    role: digit === "1" ? "homeowner" : "contractor",
    reservationId: challenge.reservationId,
    issuedAt,
    deadlineAt: challenge.deadlineAt,
  }, config.streamTicketKey);
  const response = new twilio.twiml.VoiceResponse();
  response.connect().stream({ url: config.streamUrl }).parameter({ name: "ticket", value: ticket });
  response.hangup();
  return xml(response);
}
