import { Prisma } from "@prisma/client";
import { areQuoteFollowUpRemindersEnabled } from "@/lib/contractor-crm/quote-follow-ups";
import { ownsFollowUpQuote } from "@/lib/contractor-crm/quote-follow-up-server";
import { prisma } from "@/lib/prisma";

export async function sendQuoteFollowUpReminders(now = new Date()): Promise<{ sent: number; failed: number } | null> {
  if (!areQuoteFollowUpRemindersEnabled()) return null;
  const candidates = await prisma.contractorQuoteFollowUp.findMany({
    where: {
      dueAt: { lte: now },
      OR: [{ remindedFor: null }, { remindedFor: { not: { equals: prisma.contractorQuoteFollowUp.fields.dueAt } } }],
      contractor: { role: "contractor", isActive: true },
      quote: { job: { isSeeded: false } },
    },
    orderBy: [{ dueAt: "asc" }, { quoteId: "asc" }], take: 100,
    select: { contractorId: true, quoteId: true, dueAt: true },
  });
  let sent = 0;
  let failed = 0;
  for (const candidate of candidates) {
    try {
      const created = await prisma.$transaction(async (tx) => {
        const contractor = await tx.user.findFirst({
          where: { id: candidate.contractorId, role: "contractor", isActive: true }, select: { id: true },
        });
        if (!contractor) return false;
        if (!await ownsFollowUpQuote(tx, candidate.quoteId, candidate.contractorId)) throw new Error("QUOTE_RELATIONSHIP_INVALID");
        const claimed = await tx.contractorQuoteFollowUp.updateMany({
          where: {
            contractorId: candidate.contractorId, quoteId: candidate.quoteId, dueAt: candidate.dueAt,
            OR: [{ remindedFor: null }, { remindedFor: { not: candidate.dueAt } }],
          },
          data: { remindedFor: candidate.dueAt },
        });
        if (claimed.count !== 1) return false;
        await tx.notification.create({
          data: {
            userId: candidate.contractorId, type: "quote_follow_up_due", title: "Quote follow-up due",
            message: "A quote follow-up is due. Open the quote to review it.",
            relatedId: candidate.quoteId, relatedType: "quote", read: false,
          },
        });
        return true;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (created) sent++;
    } catch (error) {
      failed++;
      console.error("[QUOTE FOLLOW-UP REMINDERS] Failed to create reminder", { errorType: error instanceof Error ? error.name : "UnknownError" });
    }
  }
  return { sent, failed };
}
