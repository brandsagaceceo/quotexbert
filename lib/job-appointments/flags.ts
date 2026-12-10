import { isContractorCrmEnabled } from "@/lib/contractor-crm/policy";

export function areJobAppointmentsEnabled(): boolean {
  return (
    process.env.JOB_APPOINTMENTS_ENABLED === "true" &&
    process.env.JOB_APPOINTMENTS_DATABASE_READY === "true"
  );
}

export function areContractorCustomerAppointmentsEnabled(): boolean {
  return areJobAppointmentsEnabled() && isContractorCrmEnabled() &&
    process.env.CONTRACTOR_CUSTOMER_APPOINTMENTS_ENABLED === "true";
}

