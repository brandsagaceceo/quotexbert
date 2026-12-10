import type { Prisma } from "@prisma/client";

export async function ownsFollowUpQuote(client: Pick<Prisma.TransactionClient, "quote">, quoteId: string, contractorId: string): Promise<boolean> {
  const quote = await client.quote.findFirst({
    where: {
      id: quoteId, contractorId, job: { isSeeded: false },
      conversation: { contractorId },
    },
    select: { jobId: true, conversation: { select: { jobId: true } } },
  });
  return Boolean(quote && quote.jobId === quote.conversation.jobId);
}
