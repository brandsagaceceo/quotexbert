export interface VoiceAdminSettings {
  businessInformation: string;
  greeting: string;
  privacyNotice: string;
  maxDurationSeconds: number;
  monthlyBudgetUsdMicros: number;
  estimatedRateUsdMicros: number;
  retentionDays: number;
}

export function isVoiceAdminStorageAvailable(): boolean {
  const vercel = process.env.VERCEL_ENV;
  const preview = vercel
    ? vercel === "preview" || vercel === "development"
    : process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";
  return preview && process.env.VOICE_RECEPTIONIST_PREVIEW_DATABASE_READY === "true";
}

export function parseVoiceAdminSettings(value: unknown): VoiceAdminSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const keys = [
    "businessInformation", "greeting", "privacyNotice", "maxDurationSeconds",
    "monthlyBudgetUsdMicros", "estimatedRateUsdMicros", "retentionDays",
  ];
  if (Object.keys(input).some((key) => !keys.includes(key))) return null;
  const text = (item: unknown, max: number): item is string =>
    typeof item === "string" && item.trim().length > 0 && item.length <= max;
  const integer = (item: unknown, max: number): item is number =>
    typeof item === "number" && Number.isSafeInteger(item) && item > 0 && item <= max;
  if (
    !text(input.businessInformation, 1000) ||
    !text(input.greeting, 300) ||
    !text(input.privacyNotice, 1000) ||
    !integer(input.maxDurationSeconds, 3600) ||
    !integer(input.monthlyBudgetUsdMicros, 2147483647) ||
    !integer(input.estimatedRateUsdMicros, 2147483647) ||
    !integer(input.retentionDays, 365)
  ) return null;
  return {
    businessInformation: input.businessInformation.trim(),
    greeting: input.greeting.trim(),
    privacyNotice: input.privacyNotice.trim(),
    maxDurationSeconds: input.maxDurationSeconds,
    monthlyBudgetUsdMicros: input.monthlyBudgetUsdMicros,
    estimatedRateUsdMicros: input.estimatedRateUsdMicros,
    retentionDays: input.retentionDays,
  };
}

export function isSameOriginMutation(request: Request): boolean {
  const origin = request.headers.get("origin");
  return origin !== null && origin === new URL(request.url).origin;
}
