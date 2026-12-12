import {
  getAssistantNavigationIntent,
  getContractorOfficeNavigationIntent,
} from "@/lib/ai-assistant-navigation";

export type ReceptionistRole = "homeowner" | "contractor";

export interface ReceptionistLimits {
  maxDurationSeconds: number;
  monthlyBudgetUsdMicros: number;
  perMinuteUsdMicros: number;
}

export function parseReceptionistLimits(value: unknown): ReceptionistLimits | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const positiveInteger = (item: unknown): item is number =>
    typeof item === "number" && Number.isSafeInteger(item) && item > 0;
  if (
    !positiveInteger(input.maxDurationSeconds) ||
    input.maxDurationSeconds > 3600 ||
    !positiveInteger(input.monthlyBudgetUsdMicros) ||
    !positiveInteger(input.perMinuteUsdMicros)
  ) return null;
  return {
    maxDurationSeconds: input.maxDurationSeconds,
    monthlyBudgetUsdMicros: input.monthlyBudgetUsdMicros,
    perMinuteUsdMicros: input.perMinuteUsdMicros,
  };
}

export function estimateReceptionistCallMicros(
  seconds: number,
  perMinuteUsdMicros: number,
): number | null {
  if (
    !Number.isSafeInteger(seconds) || seconds < 0 ||
    !Number.isSafeInteger(perMinuteUsdMicros) || perMinuteUsdMicros <= 0
  ) return null;
  const cost =
    (BigInt(seconds) * BigInt(perMinuteUsdMicros) + BigInt(59)) / BigInt(60);
  return cost <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cost) : null;
}

export function classifyReceptionistNavigation(
  role: ReceptionistRole,
  message: string,
) {
  if (typeof message !== "string" || !message.trim() || message.length > 1200) {
    throw new Error("A message of 1 to 1200 characters is required.");
  }
  return {
    homeownerIntent: getAssistantNavigationIntent(message),
    contractorIntent:
      role === "contractor" ? getContractorOfficeNavigationIntent(message) : null,
  };
}

export interface CallbackRequest {
  callbackNumber: string;
  reason: string;
}

export function prepareCallbackRequest(
  value: unknown,
  consent: boolean,
): CallbackRequest {
  if (consent !== true) throw new Error("Callback consent is required.");
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid callback request.");
  }
  const request = value as Record<string, unknown>;
  if (
    typeof request.callbackNumber !== "string" ||
    !/^\+[1-9]\d{7,14}$/.test(request.callbackNumber.trim()) ||
    typeof request.reason !== "string" ||
    !request.reason.trim() || request.reason.length > 300
  ) throw new Error("Enter an international phone number and a short reason.");
  return {
    callbackNumber: request.callbackNumber.trim(),
    reason: request.reason.trim(),
  };
}

export interface CallSummary {
  role: ReceptionistRole;
  durationSeconds: number;
  summary: string;
  humanFollowUpRequested: boolean;
}

export function prepareCallSummary(value: unknown, consent: boolean): CallSummary {
  if (consent !== true) throw new Error("Consent to retain a call summary is required.");
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid call summary.");
  }
  const input = value as Record<string, unknown>;
  if (
    (input.role !== "homeowner" && input.role !== "contractor") ||
    typeof input.durationSeconds !== "number" ||
    !Number.isSafeInteger(input.durationSeconds) ||
    input.durationSeconds < 0 || input.durationSeconds > 3600 ||
    typeof input.summary !== "string" ||
    !input.summary.trim() || input.summary.length > 1000 ||
    typeof input.humanFollowUpRequested !== "boolean"
  ) throw new Error("Enter a valid duration, summary and follow-up choice.");
  return {
    role: input.role,
    durationSeconds: input.durationSeconds,
    summary: input.summary.trim(),
    humanFollowUpRequested: input.humanFollowUpRequested,
  };
}
