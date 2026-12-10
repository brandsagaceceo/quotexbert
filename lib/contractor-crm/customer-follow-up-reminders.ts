import { Prisma } from "@prisma/client";
import { isContractorCrmEnabled } from "@/lib/contractor-crm/policy";
import { prisma } from "@/lib/prisma";

export function areCustomerFollowUpRemindersEnabled(): boolean {
  return isContractorCrmEnabled() && process.env.CONTRACTOR_CUSTOMER_FOLLOWUP_REMINDERS_ENABLED === "true" &&
    process.env.CONTRACTOR_CUSTOMER_FOLLOWUP_REMINDERS_DATABASE_READY === "true";
}

export async function sendCustomerFollowUpReminders(now = new Date()): Promise<{ sent: number; failed: number } | null> {
  if (!areCustomerFollowUpRemindersEnabled()) return null;
  const candidates = await prisma.contractorCustomer.findMany({
    where: {
      status: { in: ["new", "active"] }, nextFollowUpAt: { lte: now },
      OR: [{ followUpRemindedFor: null }, { followUpRemindedFor: { not: { equals: prisma.contractorCustomer.fields.nextFollowUpAt } } }],
      contractor: { role: "contractor", isActive: true },
    },
    orderBy: [{ nextFollowUpAt: "asc" }, { id: "asc" }], take: 100,
    select: { id: true, contractorId: true, nextFollowUpAt: true },
  });
  let sent = 0;
  let failed = 0;
  for (const candidate of candidates) {
    if (!candidate.nextFollowUpAt) {
      failed++;
      console.error("[CUSTOMER FOLLOW-UP REMINDERS] Candidate has no follow-up date");
      continue;
    }
    try {
      const created = await prisma.$transaction(async (tx) => {
        const claimed = await tx.contractorCustomer.updateMany({
          where: {
            id: candidate.id, contractorId: candidate.contractorId,
            status: { in: ["new", "active"] }, nextFollowUpAt: candidate.nextFollowUpAt,
            contractor: { role: "contractor", isActive: true },
            OR: [{ followUpRemindedFor: null }, { followUpRemindedFor: { not: candidate.nextFollowUpAt } }],
          },
          data: { followUpRemindedFor: candidate.nextFollowUpAt },
        });
        if (claimed.count !== 1) return false;
        await tx.notification.create({
          data: {
            userId: candidate.contractorId, type: "customer_follow_up_due", title: "Customer follow-up due",
            message: "A private customer follow-up is due. Open your customer list to review it.",
            relatedId: candidate.id, relatedType: "contractor_customer", read: false,
          },
        });
        return true;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (created) sent++;
    } catch (error) {
      failed++;
      console.error("[CUSTOMER FOLLOW-UP REMINDERS] Failed to create reminder", { errorType: error instanceof Error ? error.name : "UnknownError" });
    }
  }
  return { sent, failed };
}
