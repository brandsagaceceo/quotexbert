import { isContractorCrmEnabled, parseCustomerInput } from "@/lib/contractor-crm/policy";

export function areCustomerInquiriesEnabled(): boolean {
  return isContractorCrmEnabled() &&
    process.env.CONTRACTOR_CUSTOMER_INQUIRIES_ENABLED === "true" &&
    process.env.CONTRACTOR_CUSTOMER_INQUIRIES_DATABASE_READY === "true" &&
    process.env.CONTRACTOR_CUSTOMER_INQUIRIES_RATE_LIMIT_READY === "true";
}

export function parseCustomerInquiry(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.token !== "string" || !/^[a-f0-9]{64}$/.test(input.token) ||
      typeof input.message !== "string" || !input.message.trim() || input.message.length > 5000 ||
      input.consent !== true || input.website !== "") return null;
  const customer = parseCustomerInput({
    name: input.name, email: input.email, phone: input.phone,
    status: "new", notes: input.message, nextFollowUpAt: "",
  });
  if (!customer || (!customer.email && !customer.phone)) return null;
  return { token: input.token, customer };
}
