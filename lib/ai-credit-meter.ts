import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  isContractorAiCreditSpendingEnabled,
  isUniversalAiCreditFallbackDatabaseReady,
  isUniversalAiCreditFallbackEnabled,
} from "@/lib/credit-flags";
import {
  postAiCreditEntry,
  postUniversalCreditEntry,
  type CreditLedgerSource,
} from "@/lib/contractor-credits";

export const CONTRACTOR_ASSISTANT_MAX_OUTPUT_TOKENS = 1_400;

const CREDITS_PER_MILLION = 1_000_000;
const AI_SOURCES: readonly CreditLedgerSource[] = [
  "trial",
  "subscription",
  "legacy",
  "administrative",
];
export const AI_CREDIT_RESERVATION_TTL_MS = 15 * 60 * 1000;
const METERING_KEY_PREFIXES = [
  "contractor-ai-reserve:",
  "contractor-ai-settle:",
  "contractor-ai-refund:",
] as const;

export interface AiCreditMeterConfig {
  model: string;
  inputCreditsPerMillion: number;
  cachedInputCreditsPerMillion: number;
  outputCreditsPerMillion: number;
  inputCostUsdMicrosPerMillion: number;
  cachedInputCostUsdMicrosPerMillion: number;
  outputCostUsdMicrosPerMillion: number;
  dailyCreditLimit: number;
  monthlyCreditLimit: number;
  maxInputTokens: number;
  lowBalanceThreshold: number | null;
}

export interface AiUsageMeasurement {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
}

export interface AiCreditReservationItem {
  wallet: "ai" | "universal";
  source: CreditLedgerSource | "purchased";
  usageId: string;
  idempotencyKey: string;
  credits: number;
}

export interface AiCreditReservation {
  contractorId: string;
  operationId: string;
  model: string;
  items: AiCreditReservationItem[];
  totalCredits: number;
  estimatedInputTokens: number;
  maxOutputTokens: number;
}

export type ContractorAiCreditSummary = {
  dailySpentCredits: number;
  monthlySpentCredits: number;
  dailyCreditLimit: number;
  monthlyCreditLimit: number;
  lowBalanceThreshold: number | null;
};

function readPositiveInteger(name: string): number | null {
  const raw = process.env[name];
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : null;
}

export function getAiCreditMeterConfig(
  model: string,
): AiCreditMeterConfig | null {
  const primaryModel = process.env.AI_PREPAID_METER_MODEL;
  const alternateModel = process.env.AI_PREPAID_ALTERNATE_METER_MODEL;
  if (!model || (primaryModel && alternateModel && primaryModel === alternateModel))
    return null;
  const ratePrefix = primaryModel === model
    ? "AI_PREPAID"
    : alternateModel === model
      ? "AI_PREPAID_ALTERNATE"
      : null;
  if (!ratePrefix) return null;
  const inputCreditsPerMillion = readPositiveInteger(
    `${ratePrefix}_INPUT_CREDITS_PER_MILLION`,
  );
  const cachedInputCreditsPerMillion = readPositiveInteger(
    `${ratePrefix}_CACHED_INPUT_CREDITS_PER_MILLION`,
  );
  const outputCreditsPerMillion = readPositiveInteger(
    `${ratePrefix}_OUTPUT_CREDITS_PER_MILLION`,
  );
  const inputCostUsdMicrosPerMillion = readPositiveInteger(
    `${ratePrefix}_INPUT_COST_USD_MICROS_PER_MILLION`,
  );
  const cachedInputCostUsdMicrosPerMillion = readPositiveInteger(
    `${ratePrefix}_CACHED_INPUT_COST_USD_MICROS_PER_MILLION`,
  );
  const outputCostUsdMicrosPerMillion = readPositiveInteger(
    `${ratePrefix}_OUTPUT_COST_USD_MICROS_PER_MILLION`,
  );
  const dailyCreditLimit = readPositiveInteger("AI_PREPAID_DAILY_CREDIT_LIMIT");
  const monthlyCreditLimit = readPositiveInteger(
    "AI_PREPAID_MONTHLY_CREDIT_LIMIT",
  );
  const maxInputTokens = readPositiveInteger("AI_PREPAID_MAX_INPUT_TOKENS");
  if (
    inputCreditsPerMillion === null ||
    cachedInputCreditsPerMillion === null ||
    outputCreditsPerMillion === null ||
    inputCostUsdMicrosPerMillion === null ||
    cachedInputCostUsdMicrosPerMillion === null ||
    outputCostUsdMicrosPerMillion === null ||
    dailyCreditLimit === null ||
    monthlyCreditLimit === null ||
    maxInputTokens === null
  )
    return null;

  const rawLowBalance = process.env.AI_PREPAID_LOW_BALANCE_THRESHOLD;
  let lowBalanceThreshold: number | null = null;
  if (rawLowBalance !== undefined) {
    if (!/^(0|[1-9]\d*)$/.test(rawLowBalance)) return null;
    lowBalanceThreshold = Number(rawLowBalance);
    if (!Number.isSafeInteger(lowBalanceThreshold)) return null;
  }

  return {
    model,
    inputCreditsPerMillion,
    cachedInputCreditsPerMillion,
    outputCreditsPerMillion,
    inputCostUsdMicrosPerMillion,
    cachedInputCostUsdMicrosPerMillion,
    outputCostUsdMicrosPerMillion,
    dailyCreditLimit,
    monthlyCreditLimit,
    maxInputTokens,
    lowBalanceThreshold,
  };
}

export function estimateInputTokenUpperBound(input: unknown): number | null {
  try {
    const serialized = JSON.stringify(input);
    if (typeof serialized !== "string") return null;
    const estimate = Buffer.byteLength(serialized, "utf8") + 1_024;
    return Number.isSafeInteger(estimate) ? estimate : null;
  } catch {
    return null;
  }
}

export function calculateReservedAiCredits(
  estimatedInputTokens: number,
  maxOutputTokens: number,
  config: AiCreditMeterConfig,
): number | null {
  if (
    !Number.isSafeInteger(estimatedInputTokens) ||
    estimatedInputTokens <= 0 ||
    estimatedInputTokens > config.maxInputTokens ||
    !Number.isSafeInteger(maxOutputTokens) ||
    maxOutputTokens <= 0
  ) {
    return null;
  }
  const inputRate = Math.max(
    config.inputCreditsPerMillion,
    config.cachedInputCreditsPerMillion,
  );
  const credits =
    (BigInt(estimatedInputTokens) * BigInt(inputRate) +
      BigInt(maxOutputTokens) * BigInt(config.outputCreditsPerMillion) +
      BigInt(CREDITS_PER_MILLION - 1)) /
    BigInt(CREDITS_PER_MILLION);
  if (
    credits <= BigInt(0) ||
    credits > BigInt(2_147_483_647) ||
    credits > BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    return null;
  }
  return Number(credits);
}

export function calculateActualAiCredits(
  usage: AiUsageMeasurement,
  config: AiCreditMeterConfig,
): number | null {
  if (
    !Number.isSafeInteger(usage.inputTokens) ||
    usage.inputTokens < 0 ||
    !Number.isSafeInteger(usage.cachedInputTokens) ||
    usage.cachedInputTokens < 0 ||
    usage.cachedInputTokens > usage.inputTokens ||
    !Number.isSafeInteger(usage.outputTokens) ||
    usage.outputTokens < 0
  ) {
    return null;
  }
  const uncachedInputTokens = usage.inputTokens - usage.cachedInputTokens;
  const numerator =
    BigInt(uncachedInputTokens) * BigInt(config.inputCreditsPerMillion) +
    BigInt(usage.cachedInputTokens) *
      BigInt(config.cachedInputCreditsPerMillion) +
    BigInt(usage.outputTokens) * BigInt(config.outputCreditsPerMillion);
  const credits =
    (numerator + BigInt(CREDITS_PER_MILLION - 1)) / BigInt(CREDITS_PER_MILLION);
  return credits <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(credits) : null;
}

export function calculateProviderCostUsdMicros(
  usage: AiUsageMeasurement,
  config: AiCreditMeterConfig,
): bigint | null {
  if (
    !Number.isSafeInteger(usage.inputTokens) ||
    usage.inputTokens < 0 ||
    !Number.isSafeInteger(usage.cachedInputTokens) ||
    usage.cachedInputTokens < 0 ||
    usage.cachedInputTokens > usage.inputTokens ||
    !Number.isSafeInteger(usage.outputTokens) ||
    usage.outputTokens < 0
  ) {
    return null;
  }
  const uncachedInputTokens = usage.inputTokens - usage.cachedInputTokens;
  const numerator =
    BigInt(uncachedInputTokens) * BigInt(config.inputCostUsdMicrosPerMillion) +
    BigInt(usage.cachedInputTokens) *
      BigInt(config.cachedInputCostUsdMicrosPerMillion) +
    BigInt(usage.outputTokens) * BigInt(config.outputCostUsdMicrosPerMillion);
  const cost =
    (numerator + BigInt(CREDITS_PER_MILLION - 1)) / BigInt(CREDITS_PER_MILLION);
  return cost <= BigInt("9223372036854775807") ? cost : null;
}

export function allocateAiCreditSources(
  requiredCredits: number,
  sourceBalances: Partial<Record<CreditLedgerSource, number>>,
  universalAiBalance: number,
  allowUniversalFallback: boolean,
): Array<{ source: CreditLedgerSource | "purchased"; credits: number }> | null {
  if (!Number.isSafeInteger(requiredCredits) || requiredCredits <= 0)
    return null;
  let remaining = requiredCredits;
  const allocations: Array<{
    source: CreditLedgerSource | "purchased";
    credits: number;
  }> = [];
  for (const source of AI_SOURCES) {
    const balance = sourceBalances[source] ?? 0;
    if (!Number.isSafeInteger(balance) || balance < 0) return null;
    const credits = Math.min(balance, remaining);
    if (credits > 0) allocations.push({ source, credits });
    remaining -= credits;
    if (remaining === 0) return allocations;
  }
  if (allowUniversalFallback) {
    if (!Number.isSafeInteger(universalAiBalance) || universalAiBalance < 0) {
      return null;
    }
    const credits = Math.min(universalAiBalance, remaining);
    if (credits > 0) allocations.push({ source: "purchased", credits });
    remaining -= credits;
  }
  return remaining === 0 ? allocations : null;
}

export function allocateAiCreditSettlement(
  reservations: AiCreditReservationItem[],
  actualCredits: number,
): Array<{
  item: AiCreditReservationItem;
  chargedCredits: number;
  releasedCredits: number;
}> | null {
  const reservedCredits = reservations.reduce(
    (total, item) => total + item.credits,
    0,
  );
  if (
    !Number.isSafeInteger(actualCredits) ||
    actualCredits < 0 ||
    actualCredits > reservedCredits
  ) {
    return null;
  }
  let remaining = actualCredits;
  return reservations.map((item) => {
    const chargedCredits = Math.min(item.credits, remaining);
    remaining -= chargedCredits;
    return {
      item,
      chargedCredits,
      releasedCredits: item.credits - chargedCredits,
    };
  });
}

export function isValidAiCreditRequestId(requestId: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    requestId,
  );
}

export function getAiCreditSpendLimitViolation(
  dailySpentCredits: number,
  monthlySpentCredits: number,
  requestedCredits: number,
  config: AiCreditMeterConfig,
): "daily_limit" | "monthly_limit" | null {
  if (dailySpentCredits + requestedCredits > config.dailyCreditLimit) {
    return "daily_limit";
  }
  if (monthlySpentCredits + requestedCredits > config.monthlyCreditLimit) {
    return "monthly_limit";
  }
  return null;
}

export function calculateAiCreditSpendFromEntries(
  entries: readonly {
    kind: string;
    creditsDelta: number;
    metadata: Prisma.JsonValue | null;
  }[],
): number {
  let netDelta = 0;
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.creditsDelta)) {
      throw new Error("AI_CREDIT_SPEND_SUM_INVALID");
    }
    const metadata = metadataRecord(entry.metadata);
    if (metadata.meteringVersion === 1) {
      if (entry.kind === "usage" || entry.kind === "ai_usage") {
        const status = metadata.meteringStatus;
        const spentCredits =
          status === "refunded"
            ? 0
            : status === "settled"
              ? metadata.settledCredits
              : -entry.creditsDelta;
        if (
          typeof spentCredits !== "number" ||
          !Number.isSafeInteger(spentCredits) ||
          spentCredits < 0
        ) {
          throw new Error("AI_CREDIT_SPEND_SUM_INVALID");
        }
        netDelta -= spentCredits;
      }
      continue;
    }
    netDelta += entry.creditsDelta;
  }
  if (!Number.isSafeInteger(netDelta)) {
    throw new Error("AI_CREDIT_SPEND_SUM_INVALID");
  }
  return Math.max(0, -netDelta);
}

function metadataRecord(value: Prisma.JsonValue | null): Prisma.JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

function utcDayStart(now: Date): Date {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  return start;
}

function utcMonthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

async function getSpendForPeriod(
  tx: Prisma.TransactionClient,
  contractorId: string,
  since: Date,
): Promise<number> {
  const [aiWallet, universalWallet] = await Promise.all([
    tx.aiCreditWallet.findUnique({
      where: { contractorId },
      select: { id: true },
    }),
    isUniversalAiCreditFallbackDatabaseReady()
      ? tx.universalCreditWallet.findUnique({
          where: { contractorId },
          select: { id: true },
        })
      : null,
  ]);
  const [aiEntries, universalEntries] = await Promise.all([
    aiWallet
      ? tx.aiCreditTransaction.findMany({
          where: {
            walletId: aiWallet.id,
            createdAt: { gte: since },
            kind: { in: ["usage", "refund", "adjustment"] },
          },
          select: { kind: true, creditsDelta: true, metadata: true },
        })
      : null,
    universalWallet
      ? tx.universalCreditTransaction.findMany({
          where: {
            walletId: universalWallet.id,
            purpose: "ai",
            createdAt: { gte: since },
            kind: { in: ["ai_usage", "refund", "adjustment"] },
          },
          select: { kind: true, creditsDelta: true, metadata: true },
        })
      : null,
  ]);
  return calculateAiCreditSpendFromEntries([
    ...(aiEntries ?? []),
    ...(universalEntries ?? []),
  ]);
}

export async function getContractorAiCreditSummary(
  contractorId: string,
  config: AiCreditMeterConfig,
  now = new Date(),
): Promise<ContractorAiCreditSummary> {
  return prisma.$transaction(async (tx) => {
    const [dailySpentCredits, monthlySpentCredits] = await Promise.all([
      getSpendForPeriod(tx, contractorId, utcDayStart(now)),
      getSpendForPeriod(tx, contractorId, utcMonthStart(now)),
    ]);
    return {
      dailySpentCredits,
      monthlySpentCredits,
      dailyCreditLimit: config.dailyCreditLimit,
      monthlyCreditLimit: config.monthlyCreditLimit,
      lowBalanceThreshold: config.lowBalanceThreshold,
    };
  });
}

export async function getContractorAiLifetimeSpentCredits(
  contractorId: string,
): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const [aiWallet, universalWallet] = await Promise.all([
      tx.aiCreditWallet.findUnique({
        where: { contractorId },
        select: { id: true },
      }),
      isUniversalAiCreditFallbackDatabaseReady()
        ? tx.universalCreditWallet.findUnique({
            where: { contractorId },
            select: { id: true },
          })
        : null,
    ]);
    const [aiEntries, universalEntries] = await Promise.all([
      aiWallet
        ? tx.aiCreditTransaction.aggregate({
            where: {
              walletId: aiWallet.id,
              kind: { in: ["usage", "refund", "adjustment"] },
            },
            _sum: { creditsDelta: true },
          })
        : null,
      universalWallet
        ? tx.universalCreditTransaction.aggregate({
            where: {
              walletId: universalWallet.id,
              purpose: "ai",
              kind: { in: ["ai_usage", "refund", "adjustment"] },
            },
            _sum: { creditsDelta: true },
          })
        : null,
    ]);
    const netDelta =
      (aiEntries?._sum.creditsDelta ?? 0) +
      (universalEntries?._sum.creditsDelta ?? 0);
    if (!Number.isSafeInteger(netDelta)) {
      throw new Error("AI_CREDIT_LIFETIME_SUM_INVALID");
    }
    return Math.max(0, -netDelta);
  });
}

type ReservationResult =
  | { status: "reserved"; reservation: AiCreditReservation }
  | { status: "insufficient_balance"; availableCredits: number }
  | { status: "daily_limit" | "monthly_limit" }
  | { status: "duplicate" | "expired" };

function operationKey(contractorId: string, requestId: string): string {
  return `${contractorId}:${requestId}`;
}

export async function reserveContractorAiCredits(input: {
  contractorId: string;
  requestId: string;
  operationType: "assistant" | "autopilot" | "estimate" | "receipt";
  model: string;
  estimatedInputTokens: number;
  maxOutputTokens: number;
  requiredCredits: number;
  config: AiCreditMeterConfig;
  allowUniversalFallback?: boolean;
}): Promise<ReservationResult> {
  if (!isContractorAiCreditSpendingEnabled()) {
    throw new Error("CONTRACTOR_AI_CREDIT_SPENDING_DISABLED");
  }
  if (!isValidAiCreditRequestId(input.requestId)) {
    throw new Error("AI_REQUEST_ID_INVALID");
  }
  if (
    input.model !== input.config.model ||
    input.estimatedInputTokens > input.config.maxInputTokens ||
    !Number.isSafeInteger(input.requiredCredits) ||
    input.requiredCredits <= 0
  ) {
    throw new Error("AI_CREDIT_RESERVATION_CONFIGURATION_INVALID");
  }

  const key = operationKey(input.contractorId, input.requestId);
  const reservePrefix = `contractor-ai-reserve:${key}:`;
  const allowUniversal =
    input.allowUniversalFallback === true &&
    isUniversalAiCreditFallbackEnabled();
  const allowUniversalDatabaseReads =
    isUniversalAiCreditFallbackDatabaseReady();
  const outcome = await prisma.$transaction(
    async (
      tx,
    ): Promise<
      ReservationResult | { status: "stale"; reservation: AiCreditReservation }
    > => {
      const contractor = await tx.user.findUnique({
        where: { id: input.contractorId },
        select: { role: true, isActive: true },
      });
      if (
        !contractor ||
        contractor.role !== "contractor" ||
        !contractor.isActive
      ) {
        throw new Error("ACTIVE_CONTRACTOR_REQUIRED");
      }
      const [existingAi, existingUniversal] = await Promise.all([
        tx.aiCreditTransaction.findMany({
          where: { idempotencyKey: { startsWith: reservePrefix } },
          select: {
            idempotencyKey: true,
            source: true,
            usageId: true,
            creditsDelta: true,
            metadata: true,
            createdAt: true,
          },
        }),
        allowUniversalDatabaseReads
          ? tx.universalCreditTransaction.findMany({
              where: { idempotencyKey: { startsWith: reservePrefix } },
              select: {
                idempotencyKey: true,
                usageId: true,
                creditsDelta: true,
                metadata: true,
                createdAt: true,
              },
            })
          : [],
      ]);
      if (existingAi.length || existingUniversal.length) {
        const items: AiCreditReservationItem[] = [
          ...existingAi.map((entry) => ({
            wallet: "ai" as const,
            source: entry.source as CreditLedgerSource,
            usageId: entry.usageId ?? "",
            idempotencyKey: entry.idempotencyKey,
            credits: -entry.creditsDelta,
          })),
          ...existingUniversal.map((entry) => ({
            wallet: "universal" as const,
            source: "purchased" as const,
            usageId: entry.usageId ?? "",
            idempotencyKey: entry.idempotencyKey,
            credits: -entry.creditsDelta,
          })),
        ];
        const allStaleReservations = [
          ...existingAi.map((entry) => ({
            metadata: metadataRecord(entry.metadata),
            createdAt: entry.createdAt,
          })),
          ...existingUniversal.map((entry) => ({
            metadata: metadataRecord(entry.metadata),
            createdAt: entry.createdAt,
          })),
        ];
        const staleBefore = new Date(Date.now() - AI_CREDIT_RESERVATION_TTL_MS);
        if (
          allStaleReservations.length > 0 &&
          allStaleReservations.every(
            (entry) =>
              entry.metadata.meteringStatus === "reserved" &&
              entry.createdAt <= staleBefore,
          )
        ) {
          return {
            status: "stale",
            reservation: {
              contractorId: input.contractorId,
              operationId: key,
              model: input.model,
              items,
              totalCredits: items.reduce(
                (total, item) => total + item.credits,
                0,
              ),
              estimatedInputTokens: input.estimatedInputTokens,
              maxOutputTokens: input.maxOutputTokens,
            },
          };
        }
        return { status: "duplicate" };
      }

      const now = new Date();
      const [dailySpent, monthlySpent, aiWallet, universalWallet] =
        await Promise.all([
          getSpendForPeriod(tx, input.contractorId, utcDayStart(now)),
          getSpendForPeriod(tx, input.contractorId, utcMonthStart(now)),
          tx.aiCreditWallet.findUnique({
            where: { contractorId: input.contractorId },
            select: { id: true, balanceCredits: true },
          }),
          allowUniversal
            ? tx.universalCreditWallet.findUnique({
                where: { contractorId: input.contractorId },
                select: { id: true, aiBalanceCredits: true },
              })
            : null,
        ]);
      const limitViolation = getAiCreditSpendLimitViolation(
        dailySpent,
        monthlySpent,
        input.requiredCredits,
        input.config,
      );
      if (limitViolation) return { status: limitViolation };

      const sourceBalances: Partial<Record<CreditLedgerSource, number>> = {};
      if (aiWallet) {
        const grouped = await tx.aiCreditTransaction.groupBy({
          by: ["source"],
          where: { walletId: aiWallet.id },
          _sum: { creditsDelta: true },
        });
        for (const source of AI_SOURCES) {
          sourceBalances[source] =
            grouped.find((entry) => entry.source === source)?._sum
              .creditsDelta ?? 0;
        }
        const ledgerBalance = AI_SOURCES.reduce(
          (total, source) => total + (sourceBalances[source] ?? 0),
          0,
        );
        if (
          !Number.isSafeInteger(ledgerBalance) ||
          ledgerBalance !== aiWallet.balanceCredits
        ) {
          throw new Error("AI_CREDIT_LEDGER_BALANCE_MISMATCH");
        }
      }
      const allocations = allocateAiCreditSources(
        input.requiredCredits,
        sourceBalances,
        universalWallet?.aiBalanceCredits ?? 0,
        allowUniversal,
      );
      if (!allocations) {
        const availableCredits =
          AI_SOURCES.reduce(
            (total, source) => total + (sourceBalances[source] ?? 0),
            0,
          ) + (allowUniversal ? (universalWallet?.aiBalanceCredits ?? 0) : 0);
        return { status: "insufficient_balance", availableCredits };
      }

      const reservationItems: AiCreditReservationItem[] = [];
      for (const allocation of allocations) {
        const sourceKey = allocation.source;
        const idempotencyKey = `${reservePrefix}${sourceKey}`;
        const usageId = `assistant:${key}:${sourceKey}`;
        const metadata = {
          meteringVersion: 1,
          meteringStatus: "reserved",
          requestId: input.requestId,
          operationType: input.operationType,
          reservedCredits: allocation.credits,
          estimatedInputTokens: input.estimatedInputTokens,
          maxOutputTokens: input.maxOutputTokens,
          model: input.model,
        };
        if (allocation.source === "purchased") {
          const result = await postUniversalCreditEntry(
            {
              contractorId: input.contractorId,
              kind: "ai_usage",
              purpose: "ai",
              usageId,
              creditsDelta: -allocation.credits,
              idempotencyKey,
              note: "Contractor AI usage reservation",
              metadata,
            },
            tx,
          );
          if (result.status !== "applied") {
            throw new Error("UNIVERSAL_AI_CREDIT_RESERVATION_FAILED");
          }
          reservationItems.push({
            wallet: "universal",
            source: "purchased",
            usageId,
            idempotencyKey,
            credits: allocation.credits,
          });
        } else {
          const result = await postAiCreditEntry(
            {
              contractorId: input.contractorId,
              kind: "usage",
              source: allocation.source,
              usageId,
              creditsDelta: -allocation.credits,
              idempotencyKey,
              provider: "openai",
              model: input.model,
              note: "Contractor AI usage reservation",
              metadata,
            },
            tx,
          );
          if (result.status !== "applied") {
            throw new Error("AI_CREDIT_RESERVATION_FAILED");
          }
          reservationItems.push({
            wallet: "ai",
            source: allocation.source,
            usageId,
            idempotencyKey,
            credits: allocation.credits,
          });
        }
      }
      return {
        status: "reserved",
        reservation: {
          contractorId: input.contractorId,
          operationId: key,
          model: input.model,
          items: reservationItems,
          totalCredits: input.requiredCredits,
          estimatedInputTokens: input.estimatedInputTokens,
          maxOutputTokens: input.maxOutputTokens,
        },
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  if (outcome.status !== "stale") return outcome;
  await releaseContractorAiCredits(outcome.reservation);
  return { status: "expired" };
}

export async function releaseContractorAiCredits(
  reservation: AiCreditReservation,
): Promise<void> {
  await prisma.$transaction(
    async (tx) => {
      for (const item of reservation.items) {
        if (item.wallet === "ai") {
          const entry = await tx.aiCreditTransaction.findUnique({
            where: { idempotencyKey: item.idempotencyKey },
            select: { id: true, source: true, metadata: true },
          });
          if (!entry) throw new Error("AI_CREDIT_RESERVATION_NOT_FOUND");
          const metadata = metadataRecord(entry.metadata);
          if (metadata.meteringStatus === "settled") continue;
          if (metadata.meteringStatus === "refunded") continue;
          if (metadata.meteringStatus !== "reserved") {
            throw new Error("AI_CREDIT_RESERVATION_INVALID_STATUS");
          }
          const refund = await postAiCreditEntry(
            {
              contractorId: reservation.contractorId,
              kind: "refund",
              source: entry.source as CreditLedgerSource,
              usageId: item.usageId,
              creditsDelta: item.credits,
              idempotencyKey: `contractor-ai-refund:${reservation.operationId}:${item.source}`,
              note: "Unused contractor AI reservation returned",
              metadata: {
                meteringVersion: 1,
                requestId: reservation.operationId,
              },
            },
            tx,
          );
          if (
            refund.status !== "applied" &&
            refund.status !== "already_refunded"
          ) {
            throw new Error("AI_CREDIT_RESERVATION_REFUND_FAILED");
          }
          await tx.aiCreditTransaction.update({
            where: { id: entry.id },
            data: {
              metadata: {
                ...metadata,
                meteringStatus: "refunded",
              } as Prisma.InputJsonValue,
            },
          });
        } else {
          const entry = await tx.universalCreditTransaction.findUnique({
            where: { idempotencyKey: item.idempotencyKey },
            select: { id: true, metadata: true },
          });
          if (!entry) throw new Error("UNIVERSAL_AI_RESERVATION_NOT_FOUND");
          const metadata = metadataRecord(entry.metadata);
          if (metadata.meteringStatus === "settled") continue;
          if (metadata.meteringStatus === "refunded") continue;
          if (metadata.meteringStatus !== "reserved") {
            throw new Error("UNIVERSAL_AI_RESERVATION_INVALID_STATUS");
          }
          const refund = await postUniversalCreditEntry(
            {
              contractorId: reservation.contractorId,
              kind: "refund",
              refundOfTransactionId: entry.id,
              creditsDelta: item.credits,
              idempotencyKey: `contractor-ai-refund:${reservation.operationId}:${item.source}`,
              note: "Unused contractor AI reservation returned",
              metadata: {
                meteringVersion: 1,
                requestId: reservation.operationId,
              },
            },
            tx,
          );
          if (
            refund.status !== "applied" &&
            refund.status !== "already_refunded"
          ) {
            throw new Error("UNIVERSAL_AI_RESERVATION_REFUND_FAILED");
          }
          await tx.universalCreditTransaction.update({
            where: { id: entry.id },
            data: {
              metadata: {
                ...metadata,
                meteringStatus: "refunded",
              } as Prisma.InputJsonValue,
            },
          });
        }
      }
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

export async function settleContractorAiCredits(
  input: {
    reservation: AiCreditReservation;
    usage: AiUsageMeasurement;
    actualCredits: number;
    providerCostUsdMicros: bigint;
  },
  transaction?: Prisma.TransactionClient,
): Promise<{
  balanceCredits: number;
  universalBalanceCredits: number;
  includedAiCreditsCharged: boolean;
}> {
  const allocations = allocateAiCreditSettlement(
    input.reservation.items,
    input.actualCredits,
  );
  if (!allocations) throw new Error("AI_CREDIT_SETTLEMENT_EXCEEDS_RESERVATION");
  const settle = async (tx: Prisma.TransactionClient) => {
    for (const [index, allocation] of allocations.entries()) {
      const item = allocation.item;
      const metadataPatch = {
        meteringStatus: "settled",
        reservedCredits: item.credits,
        settledCredits: allocation.chargedCredits,
        actualCredits: input.actualCredits,
        actualInputTokens: input.usage.inputTokens,
        cachedInputTokens: input.usage.cachedInputTokens,
        actualOutputTokens: input.usage.outputTokens,
        actualProviderCostUsdMicros: input.providerCostUsdMicros.toString(),
        providerCostCurrency: "USD",
      };
      if (item.wallet === "ai") {
        const entry = await tx.aiCreditTransaction.findUnique({
          where: { idempotencyKey: item.idempotencyKey },
          select: { id: true, metadata: true },
        });
        if (!entry) throw new Error("AI_CREDIT_RESERVATION_NOT_FOUND");
        const metadata = metadataRecord(entry.metadata);
        if (metadata.meteringStatus !== "reserved") {
          throw new Error("AI_CREDIT_RESERVATION_NOT_PENDING");
        }
        await tx.aiCreditTransaction.update({
          where: { id: entry.id },
          data: {
            ...(index === 0
              ? {
                  inputTokens: input.usage.inputTokens,
                  outputTokens: input.usage.outputTokens,
                  actualCostMicros: input.providerCostUsdMicros,
                }
              : {}),
            metadata: {
              ...metadata,
              ...metadataPatch,
            } as Prisma.InputJsonValue,
          },
        });
        if (allocation.releasedCredits > 0) {
          const adjustment =
            allocation.releasedCredits === item.credits
              ? await postAiCreditEntry(
                  {
                    contractorId: input.reservation.contractorId,
                    kind: "refund",
                    source: item.source as CreditLedgerSource,
                    usageId: item.usageId,
                    creditsDelta: item.credits,
                    idempotencyKey: `contractor-ai-settle:${input.reservation.operationId}:${item.source}`,
                    note: "Unused contractor AI reservation returned",
                    metadata: metadataPatch,
                  },
                  tx,
                )
              : await postAiCreditEntry(
                  {
                    contractorId: input.reservation.contractorId,
                    kind: "adjustment",
                    source: item.source as CreditLedgerSource,
                    usageId: item.usageId,
                    creditsDelta: allocation.releasedCredits,
                    idempotencyKey: `contractor-ai-settle:${input.reservation.operationId}:${item.source}`,
                    note: "Unused contractor AI reservation returned",
                    metadata: metadataPatch,
                  },
                  tx,
                );
          if (
            adjustment.status !== "applied" &&
            adjustment.status !== "already_refunded" &&
            adjustment.status !== "already_applied"
          ) {
            throw new Error("AI_CREDIT_SETTLEMENT_ADJUSTMENT_FAILED");
          }
        }
      } else {
        const entry = await tx.universalCreditTransaction.findUnique({
          where: { idempotencyKey: item.idempotencyKey },
          select: { id: true, metadata: true },
        });
        if (!entry) throw new Error("UNIVERSAL_AI_RESERVATION_NOT_FOUND");
        const metadata = metadataRecord(entry.metadata);
        if (metadata.meteringStatus !== "reserved") {
          throw new Error("UNIVERSAL_AI_RESERVATION_NOT_PENDING");
        }
        await tx.universalCreditTransaction.update({
          where: { id: entry.id },
          data: {
            metadata: {
              ...metadata,
              ...metadataPatch,
            } as Prisma.InputJsonValue,
          },
        });
        if (allocation.releasedCredits > 0) {
          const adjustment =
            allocation.releasedCredits === item.credits
              ? await postUniversalCreditEntry(
                  {
                    contractorId: input.reservation.contractorId,
                    kind: "refund",
                    refundOfTransactionId: entry.id,
                    creditsDelta: item.credits,
                    idempotencyKey: `contractor-ai-settle:${input.reservation.operationId}:${item.source}`,
                    note: "Unused contractor AI reservation returned",
                    metadata: metadataPatch,
                  },
                  tx,
                )
              : await postUniversalCreditEntry(
                  {
                    contractorId: input.reservation.contractorId,
                    kind: "adjustment",
                    purpose: "ai",
                    usageId: item.usageId,
                    creditsDelta: allocation.releasedCredits,
                    idempotencyKey: `contractor-ai-settle:${input.reservation.operationId}:${item.source}`,
                    note: "Unused contractor AI reservation returned",
                    metadata: metadataPatch,
                  },
                  tx,
                );
          if (
            adjustment.status !== "applied" &&
            adjustment.status !== "already_refunded" &&
            adjustment.status !== "already_applied"
          ) {
            throw new Error("UNIVERSAL_AI_SETTLEMENT_ADJUSTMENT_FAILED");
          }
        }
      }
    }

    const [aiWallet, universalWallet] = await Promise.all([
      tx.aiCreditWallet.findUnique({
        where: { contractorId: input.reservation.contractorId },
        select: { balanceCredits: true },
      }),
      isUniversalAiCreditFallbackDatabaseReady()
        ? tx.universalCreditWallet.findUnique({
            where: { contractorId: input.reservation.contractorId },
            select: { aiBalanceCredits: true },
          })
        : null,
    ]);
    const includedAiCreditsCharged = allocations.some(
      ({ item, chargedCredits }) =>
        item.wallet === "ai" &&
        (item.source === "subscription" || item.source === "trial") &&
        chargedCredits > 0,
    );
    return {
      balanceCredits: aiWallet?.balanceCredits ?? 0,
      universalBalanceCredits: universalWallet?.aiBalanceCredits ?? 0,
      includedAiCreditsCharged,
    };
  };
  if (transaction) return settle(transaction);
  return prisma.$transaction(settle, {
    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  });
}
