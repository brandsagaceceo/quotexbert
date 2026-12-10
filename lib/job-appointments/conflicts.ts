import type { Prisma } from "@prisma/client";
import { areContractorCustomerAppointmentsEnabled } from "@/lib/job-appointments/flags";
import { hasAppointmentConflict, type AppointmentTimeRange } from "@/lib/job-appointments/policy";

export async function hasCalendarConflict(
  tx: Prisma.TransactionClient,
  candidate: AppointmentTimeRange,
  contractorId: string,
  options: { homeownerId?: string; excludeJobAppointmentId?: string; excludeCustomerAppointmentId?: string } = {},
): Promise<boolean> {
  const startsAt = {
    gte: new Date(candidate.startsAt.getTime() - 4 * 60 * 60 * 1000),
    lt: new Date(candidate.startsAt.getTime() + candidate.durationMinutes * 60 * 1000),
  };
  const jobAppointments = await tx.jobAppointment.findMany({
    where: {
      ...(options.excludeJobAppointmentId ? { id: { not: options.excludeJobAppointmentId } } : {}),
      status: { in: ["requested", "confirmed"] }, startsAt,
      OR: [
        { contractorId },
        ...(options.homeownerId ? [{ homeownerId: options.homeownerId }] : []),
      ],
    },
    select: { startsAt: true, durationMinutes: true },
  });
  if (hasAppointmentConflict(candidate, jobAppointments)) return true;
  if (!areContractorCustomerAppointmentsEnabled()) return false;
  const privateAppointments = await tx.contractorCustomerAppointment.findMany({
    where: {
      contractorId, status: { in: ["requested", "confirmed"] }, startsAt,
      ...(options.excludeCustomerAppointmentId ? { id: { not: options.excludeCustomerAppointmentId } } : {}),
    },
    select: { startsAt: true, durationMinutes: true },
  });
  return hasAppointmentConflict(candidate, privateAppointments);
}
