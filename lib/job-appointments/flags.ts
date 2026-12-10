import { isContractorCrmEnabled } from "@/lib/contractor-crm/policy";
import { arePrivateCustomerProjectsEnabled } from "@/lib/contractor-crm/private-projects";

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

export function arePrivateProjectAppointmentsEnabled(): boolean {
  return areContractorCustomerAppointmentsEnabled() && arePrivateCustomerProjectsEnabled() &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_APPOINTMENTS_ENABLED === "true" &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_APPOINTMENTS_DATABASE_READY === "true";
}

