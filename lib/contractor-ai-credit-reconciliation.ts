import { prisma } from "@/lib/prisma";
import {
  AI_CREDIT_RESERVATION_TTL_MS,
  isValidAiCreditRequestId,
  releaseContractorAiCredits,
  type AiCreditReservationItem,
} from "@/lib/ai-credit-meter";
import {
  isAiPrepaidCreditsEnabled,
  isUniversalAiCreditFallbackDatabaseReady,
  isUniversalCreditsEnabled,
} from "@/lib/credit-flags";
import type { CreditLedgerSource } from "@/lib/contractor-credits";

const SOURCES: readonly CreditLedgerSource[] = [
  "trial", "subscription", "legacy", "administrative",
];

export function isAiCreditReconciliationEnabled(): boolean {
  return process.env.CONTRACTOR_AI_CREDIT_RECONCILIATION_ENABLED === "true" &&
    isAiPrepaidCreditsEnabled() &&
    (process.env.VERCEL_ENV === "production" ||
      (process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" &&
        process.env.CONTRACTOR_AI_CREDIT_RECONCILIATION_PREVIEW_ENABLED === "true"));
}

type Candidate = {
  idempotencyKey: string;
  usageId: string | null;
  creditsDelta: number;
  metadata: unknown;
  wallet: { contractorId: string | null };
  source: string;
};

function reservationForCandidate(candidate: Candidate, wallet: "ai" | "universal") {
  const metadata = candidate.metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new Error("AI_RESERVATION_METADATA_INVALID");
  }
  const data = metadata as Record<string, unknown>;
  const contractorId = candidate.wallet.contractorId;
  const requestId = data.requestId;
  const source = candidate.source;
  if (!contractorId || typeof requestId !== "string" ||
      !isValidAiCreditRequestId(requestId) ||
      data.meteringStatus !== "reserved" ||
      typeof data.model !== "string" || !data.model ||
      !Number.isSafeInteger(candidate.creditsDelta) || candidate.creditsDelta >= 0 ||
      (wallet === "ai" ? !SOURCES.includes(source as CreditLedgerSource) : source !== "purchased")) {
    throw new Error("AI_RESERVATION_INVALID");
  }
  const operationId = `${contractorId}:${requestId}`;
  if (candidate.idempotencyKey !== `contractor-ai-reserve:${operationId}:${source}` ||
      candidate.usageId !== `assistant:${operationId}:${source}`) {
    throw new Error("AI_RESERVATION_REFERENCE_INVALID");
  }
  const item: AiCreditReservationItem = {
    wallet,
    source: source as CreditLedgerSource | "purchased",
    usageId: candidate.usageId,
    idempotencyKey: candidate.idempotencyKey,
    credits: -candidate.creditsDelta,
  };
  return {
    contractorId, operationId, model: data.model, items: [item],
    totalCredits: item.credits, estimatedInputTokens: 0, maxOutputTokens: 0,
  };
}

export async function reconcileAiCreditReservations(now = new Date()) {
  if (!isAiCreditReconciliationEnabled()) {
    throw new Error("AI_CREDIT_RECONCILIATION_DISABLED");
  }
  const universalReady = isUniversalAiCreditFallbackDatabaseReady();
  const universalEnabled = universalReady && isUniversalCreditsEnabled();
  const where = {
    idempotencyKey: { startsWith: "contractor-ai-reserve:" },
    createdAt: { lte: new Date(now.getTime() - AI_CREDIT_RESERVATION_TTL_MS) },
    metadata: { path: ["meteringStatus"], equals: "reserved" },
  };
  const select = {
    idempotencyKey: true, usageId: true, creditsDelta: true,
    metadata: true, source: true, wallet: { select: { contractorId: true } },
  } as const;
  const [ai, universal] = await Promise.all([
    prisma.aiCreditTransaction.findMany({ where, select, orderBy: { createdAt: "asc" }, take: 100 }),
    universalEnabled
      ? prisma.universalCreditTransaction.findMany({ where, select, orderBy: { createdAt: "asc" }, take: 100 })
      : [],
  ]);
  const result = { checked: 0, failed: 0, universalSkipped: !universalEnabled };
  for (const [wallet, entries] of [["ai", ai], ["universal", universal]] as const) {
    for (const entry of entries) {
      result.checked++;
      try {
        await releaseContractorAiCredits(reservationForCandidate(entry, wallet));
      } catch (error) {
        result.failed++;
        console.error("[AI CREDIT RECONCILIATION] Reservation check failed", {
          errorType: error instanceof Error ? error.name : "UnknownError",
        });
      }
    }
  }
  return result;
}
