import type { Prisma } from "@prisma/client";
import { isContractorAutoPilotDatabaseReady } from "@/lib/contractor-autopilot/flags";

export function areAutoPilotConversationPausesEnabled(): boolean {
  if (!isContractorAutoPilotDatabaseReady() ||
      process.env.CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_ENABLED !== "true" ||
      process.env.CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_DATABASE_READY !== "true") return false;
  return process.env.VERCEL_ENV === "production" ||
    (process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" && process.env.CONTRACTOR_AUTOPILOT_CONVERSATION_PAUSES_PREVIEW_ENABLED === "true");
}

export async function lockAutoPilotConversation(
  tx: Pick<Prisma.TransactionClient, "contractorAutoPilotConversationPause">,
  conversationId: string,
  contractorId: string,
): Promise<boolean> {
  const state = await tx.contractorAutoPilotConversationPause.upsert({
    where: { conversationId },
    create: { conversationId, contractorId, paused: false },
    update: { revision: { increment: 1 } },
    select: { paused: true },
  });
  return state.paused;
}
