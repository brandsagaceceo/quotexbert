import { isContractorCrmEnabled } from "@/lib/contractor-crm/policy";

export function areCustomerNotesEnabled(): boolean {
  return isContractorCrmEnabled() &&
    process.env.CONTRACTOR_CUSTOMER_NOTES_ENABLED === "true" &&
    process.env.CONTRACTOR_CUSTOMER_NOTES_DATABASE_READY === "true";
}
