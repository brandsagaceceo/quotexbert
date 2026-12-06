export function areJobAppointmentsEnabled(): boolean {
  return (
    process.env.JOB_APPOINTMENTS_ENABLED === "true" &&
    process.env.JOB_APPOINTMENTS_DATABASE_READY === "true"
  );
}
