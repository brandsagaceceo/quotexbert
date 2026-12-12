import { createHmac } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { isVoiceAdminStorageAvailable } from "@/lib/voice-receptionist/admin-settings";
import { prepareCallbackRequest, prepareCallSummary } from "@/lib/voice-receptionist/receptionist";

export interface VoiceCallToStore {
  callSid: string;
  role: "homeowner" | "contractor";
  startedAt: Date;
  endedAt: Date;
  estimatedCostUsdMicros: number | null;
  recordConsent: boolean;
  recordConsentAt: Date;
  summaryConsent: boolean;
  summaryConsentAt: Date | null;
  summary: string | null;
  callbackConsent: boolean;
  callbackConsentAt: Date | null;
  callbackNumber: string | null;
  callbackReason: string | null;
  humanFollowUpRequested: boolean;
}

export function prepareStoredVoiceCall(
  input: VoiceCallToStore,
  retentionDays: number,
  hashKey: string,
  now: Date,
) {
  const consentDuringCall = (value: unknown): value is Date =>
    value instanceof Date && Number.isFinite(value.getTime()) &&
    value >= input.startedAt && value <= input.endedAt;
  if (
    !/^CA[a-fA-F0-9]{32}$/.test(input.callSid) ||
    (input.role !== "homeowner" && input.role !== "contractor") ||
    input.recordConsent !== true || typeof input.summaryConsent !== "boolean" ||
    typeof input.callbackConsent !== "boolean" || typeof input.humanFollowUpRequested !== "boolean" ||
    !(input.startedAt instanceof Date) || !Number.isFinite(input.startedAt.getTime()) ||
    !(input.endedAt instanceof Date) || !Number.isFinite(input.endedAt.getTime()) ||
    !(now instanceof Date) || !Number.isFinite(now.getTime()) ||
    input.endedAt < input.startedAt || input.endedAt > now ||
    input.endedAt.getTime() - input.startedAt.getTime() > 3600000 ||
    !consentDuringCall(input.recordConsentAt) ||
    (input.summaryConsent ? !consentDuringCall(input.summaryConsentAt) : input.summaryConsentAt !== null) ||
    (input.callbackConsent ? !consentDuringCall(input.callbackConsentAt) : input.callbackConsentAt !== null) ||
    !Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 365 ||
    !/^[a-f0-9]{64}$/i.test(hashKey) ||
    (input.estimatedCostUsdMicros !== null &&
      (!Number.isInteger(input.estimatedCostUsdMicros) || input.estimatedCostUsdMicros < 0 ||
        input.estimatedCostUsdMicros > 2147483647))
  ) throw new Error("Invalid or unconsented voice call record.");

  const expiresAt = new Date(input.startedAt.getTime() + retentionDays * 86400000);
  if (expiresAt <= now) throw new Error("The call retention period has expired.");
  if (!input.summaryConsent && input.summary !== null) throw new Error("Summary consent is required.");
  if (!input.callbackConsent && (input.callbackNumber !== null || input.callbackReason !== null)) {
    throw new Error("Callback consent is required.");
  }
  const summary = input.summaryConsent
    ? prepareCallSummary({
        role: input.role,
        durationSeconds: Math.floor((input.endedAt.getTime() - input.startedAt.getTime()) / 1000),
        summary: input.summary,
        humanFollowUpRequested: input.humanFollowUpRequested,
      }, true).summary
    : null;
  const callback = input.callbackConsent
    ? prepareCallbackRequest({ callbackNumber: input.callbackNumber, reason: input.callbackReason }, true)
    : null;

  return {
    providerCallHash: createHmac("sha256", hashKey).update(input.callSid).digest("hex"),
    role: input.role,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    estimatedCostUsdMicros: input.estimatedCostUsdMicros,
    recordConsent: true,
    recordConsentAt: input.recordConsentAt,
    summaryConsent: input.summaryConsent,
    summaryConsentAt: input.summaryConsentAt,
    summary,
    callbackConsent: input.callbackConsent,
    callbackConsentAt: input.callbackConsentAt,
    callbackNumber: callback?.callbackNumber ?? null,
    callbackReason: callback?.reason ?? null,
    humanFollowUpRequested: input.humanFollowUpRequested,
    expiresAt,
  };
}

// The future provider gateway must authenticate the call and record consent
// before invoking this; this function is not connected to a webhook.
export async function storeVoiceCall(input: VoiceCallToStore) {
  if (!isVoiceAdminStorageAvailable()) throw new Error("Voice preview storage is disabled.");
  const settings = await prisma.voiceReceptionistSettings.findUnique({
    where: { id: "default" }, select: { retentionDays: true, enabled: true },
  });
  if (!settings || settings.enabled) throw new Error("Voice preview settings are unavailable or invalid.");
  const hashKey = process.env.VOICE_RECEPTIONIST_CALL_HASH_KEY;
  if (!hashKey) throw new Error("Voice call hash key is not configured.");
  const data = prepareStoredVoiceCall(input, settings.retentionDays, hashKey, new Date());
  return prisma.voiceReceptionistCall.create({ data, select: { id: true } });
}
