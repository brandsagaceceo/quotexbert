import { isContractorCrmEnabled, parseCustomerInput } from "@/lib/contractor-crm/policy";

export const INQUIRY_TIMEFRAMES = ["Not sure", "Flexible", "Within a month", "1 to 3 months", "More than 3 months"] as const;
export const INQUIRY_CONSENT_VERSION = "inquiry-share-v1";
export const INQUIRY_CONSENT_TEXT = "I agree to share these details with the contractor for this inquiry.";

export function isInquiryConsentDatabaseReady(): boolean {
  return process.env.CONTRACTOR_CUSTOMER_INQUIRIES_CONSENT_DATABASE_READY === "true";
}

export function areCustomerInquiriesEnabled(): boolean {
  return isContractorCrmEnabled() &&
    process.env.CONTRACTOR_CUSTOMER_INQUIRIES_ENABLED === "true" &&
    process.env.CONTRACTOR_CUSTOMER_INQUIRIES_DATABASE_READY === "true" &&
    isInquiryConsentDatabaseReady() &&
    process.env.CONTRACTOR_CUSTOMER_INQUIRIES_RATE_LIMIT_READY === "true";
}

export function parseCustomerInquiry(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.token !== "string" || !/^[a-f0-9]{64}$/.test(input.token) ||
      typeof input.message !== "string" || !input.message.trim() || input.message.length > 5000 ||
      input.consent !== true || input.consentVersion !== INQUIRY_CONSENT_VERSION || input.website !== "") return null;
  const optionalText = (value: unknown) =>
    value === undefined ? "" : typeof value === "string" && value.length <= 120 && !/[\r\n]/.test(value) ? value.trim() : null;
  const trade = optionalText(input.trade);
  const city = optionalText(input.city);
  const timeframe = optionalText(input.timeframe);
  if (trade === null || city === null || timeframe === null ||
    (timeframe && !INQUIRY_TIMEFRAMES.some((item) => item === timeframe))) return null;
  const details = [
    ...(trade ? [`Requested trade: ${trade}`] : []),
    ...(city ? [`Project municipality: ${city}`] : []),
    ...(timeframe ? [`Preferred timing: ${timeframe}`] : []),
  ];
  const notes = details.length ? `${details.join("\n")}\n\nInquiry:\n${input.message.trim()}` : input.message;
  const customer = parseCustomerInput({
    name: input.name, email: input.email, phone: input.phone,
    status: "new", notes, nextFollowUpAt: "",
  });
  if (!customer || (!customer.email && !customer.phone)) return null;
  return { token: input.token, customer };
}
