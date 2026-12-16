import { prisma } from "@/lib/prisma";

const DAILY_USAGE_EVENT = "ai_application_usage";
const SEO_SPEND_EVENT = "seo_drafting_spend";
const MICROS_PER_DOLLAR = 1_000_000;
const SEO_DRAFT_MIN_INPUT_TOKENS = 272_000;
const SEO_DRAFT_MIN_INPUT_RATE = 825_000;
const SEO_DRAFT_MIN_OUTPUT_RATE = 4_950_000;

export type AiUsageFeature =
  | "homeowner_assistant"
  | "homeowner_estimator"
  | "contractor_receipt"
  | "seo_drafting"
  | "visualizer";

export function getGlobalAiDailyRequestLimit(): number | null {
  const configuredLimit = process.env.AI_GLOBAL_DAILY_REQUEST_LIMIT;
  if (!configuredLimit || !/^[1-9]\d*$/.test(configuredLimit)) return null;

  const limit = Number(configuredLimit);
  return Number.isSafeInteger(limit) ? limit : null;
}

export async function reserveGlobalAiRequest(
  feature: AiUsageFeature,
): Promise<boolean> {
  const limit = getGlobalAiDailyRequestLimit();
  if (limit === null) return false;

  const now = new Date();
  const utcDayStart = new Date(now);
  utcDayStart.setUTCHours(0, 0, 0, 0);

  try {
    return await prisma.$transaction(
      async (transaction) => {
        const used = await transaction.analytics.count({
          where: {
            eventName: DAILY_USAGE_EVENT,
            timestamp: { gte: utcDayStart },
          },
        });
        if (used >= limit) return false;

        await transaction.analytics.create({
          data: {
            eventName: DAILY_USAGE_EVENT,
            eventData: { feature },
            timestamp: now,
          },
        });
        return true;
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    const errorType =
      error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
        ? error.name
        : "Error";
    console.error(
      "[AI_USAGE_BUDGET] Reservation failed; inference denied",
      errorType,
    );
    return false;
  }
}

type SeoSpendRecord = {
  reservedMicros: number;
  actualMicros: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  settledAt: string | null;
};

type SeoSpendEntry = { timestamp: Date; eventData: unknown };

export type SeoDraftBudget = {
  limitMicros: number;
  confirmedMicros: number;
  heldMicros: number;
  remainingMicros: number;
  requestCount: number;
  unresolvedCount: number;
};

function positiveInteger(value: string | undefined): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function getSeoDraftBudgetLimit(): number | null {
  return positiveInteger(process.env.SEO_DRAFT_MONTHLY_BUDGET_MICRODOLLARS);
}

function seoDraftPricing() {
  const contextTokens = positiveInteger(
    process.env.SEO_DRAFT_CONTEXT_WINDOW_TOKENS,
  );
  const inputRate = positiveInteger(
    process.env.SEO_DRAFT_INPUT_USD_MICROS_PER_MILLION,
  );
  const outputRate = positiveInteger(
    process.env.SEO_DRAFT_OUTPUT_USD_MICROS_PER_MILLION,
  );
  if (
    !contextTokens ||
    contextTokens < SEO_DRAFT_MIN_INPUT_TOKENS ||
    !inputRate ||
    inputRate < SEO_DRAFT_MIN_INPUT_RATE ||
    !outputRate ||
    outputRate < SEO_DRAFT_MIN_OUTPUT_RATE
  ) {
    return null;
  }
  return { contextTokens, inputRate, outputRate };
}

export function isSeoDraftBudgetConfigured(): boolean {
  return (
    getSeoDraftBudgetLimit() !== null &&
    seoDraftPricing() !== null &&
    getGlobalAiDailyRequestLimit() !== null
  );
}

function tokenCost(
  inputTokens: number,
  outputTokens: number,
  inputRate: number,
  outputRate: number,
) {
  const cost =
    (BigInt(inputTokens) * BigInt(inputRate) +
      BigInt(outputTokens) * BigInt(outputRate) +
      BigInt(MICROS_PER_DOLLAR - 1)) /
    BigInt(MICROS_PER_DOLLAR);
  return cost <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cost) : null;
}

function parseSeoSpendRecord(value: unknown): SeoSpendRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("InvalidSeoSpendRecord");
  }
  const record = value as Record<string, unknown>;
  const integer = (item: unknown): item is number =>
    typeof item === "number" && Number.isSafeInteger(item) && item >= 0;
  if (
    !integer(record.reservedMicros) ||
    record.reservedMicros === 0 ||
    !(
      (record.actualMicros === null &&
        record.inputTokens === null &&
        record.outputTokens === null &&
        record.settledAt === null) ||
      (integer(record.actualMicros) &&
        integer(record.inputTokens) &&
        integer(record.outputTokens) &&
        typeof record.settledAt === "string" &&
        !Number.isNaN(Date.parse(record.settledAt)) &&
        record.actualMicros <= Number(record.reservedMicros))
    )
  ) {
    throw new Error("InvalidSeoSpendRecord");
  }
  return {
    reservedMicros: Number(record.reservedMicros),
    actualMicros:
      record.actualMicros === null ? null : Number(record.actualMicros),
    inputTokens:
      record.inputTokens === null ? null : Number(record.inputTokens),
    outputTokens:
      record.outputTokens === null ? null : Number(record.outputTokens),
    settledAt: typeof record.settledAt === "string" ? record.settledAt : null,
  };
}

export function summarizeSeoDraftSpend(
  entries: SeoSpendEntry[],
  limitMicros: number,
  now = new Date(),
): SeoDraftBudget {
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  const nextMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
  );
  let confirmedMicros = 0;
  let heldMicros = 0;
  let requestCount = 0;
  let unresolvedCount = 0;
  for (const entry of entries) {
    const record = parseSeoSpendRecord(entry.eventData);
    if (entry.timestamp >= nextMonth) continue;
    const settledAt = record.settledAt ? new Date(record.settledAt) : null;
    const inMonth =
      entry.timestamp >= monthStart ||
      (settledAt !== null && settledAt >= monthStart && settledAt < nextMonth);
    if (!inMonth && settledAt !== null) continue;
    requestCount += 1;
    if (record.actualMicros === null) {
      unresolvedCount += 1;
      heldMicros += record.reservedMicros;
    } else {
      confirmedMicros += record.actualMicros;
      // Retain the full conservative reservation throughout the accounting month.
      heldMicros += record.reservedMicros;
    }
    if (
      !Number.isSafeInteger(heldMicros) ||
      !Number.isSafeInteger(confirmedMicros)
    ) {
      throw new Error("SeoSpendOverflow");
    }
  }
  return {
    limitMicros,
    confirmedMicros,
    heldMicros,
    remainingMicros: Math.max(0, limitMicros - heldMicros),
    requestCount,
    unresolvedCount,
  };
}

export async function getSeoDraftBudget(): Promise<SeoDraftBudget | null> {
  const limit = getSeoDraftBudgetLimit();
  if (limit === null) return null;
  const entries = await prisma.analytics.findMany({
    where: { eventName: SEO_SPEND_EVENT },
    select: { timestamp: true, eventData: true },
  });
  return summarizeSeoDraftSpend(entries, limit);
}

export async function reserveSeoDraftSpend(maxOutputTokens: number) {
  const limit = getSeoDraftBudgetLimit();
  const pricing = seoDraftPricing();
  if (
    !limit ||
    !pricing ||
    !Number.isSafeInteger(maxOutputTokens) ||
    maxOutputTokens <= 0
  ) {
    return null;
  }
  const reservedMicros = tokenCost(
    pricing.contextTokens,
    maxOutputTokens,
    pricing.inputRate,
    pricing.outputRate,
  );
  if (!reservedMicros) return null;

  try {
    return await prisma.$transaction(
      async (transaction) => {
        const entries = await transaction.analytics.findMany({
          where: { eventName: SEO_SPEND_EVENT },
          select: { timestamp: true, eventData: true },
        });
        const budget = summarizeSeoDraftSpend(entries, limit);
        if (reservedMicros > budget.remainingMicros) return null;
        const event = await transaction.analytics.create({
          data: {
            eventName: SEO_SPEND_EVENT,
            eventData: {
              reservedMicros,
              actualMicros: null,
              inputTokens: null,
              outputTokens: null,
              settledAt: null,
            },
          },
          select: { id: true },
        });
        return { id: event.id, reservedMicros, ...pricing, maxOutputTokens };
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    const errorType =
      error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
        ? error.name
        : "Error";
    console.error(
      "[SEO_DRAFT_BUDGET] Reservation failed; inference denied",
      errorType,
    );
    return null;
  }
}

export async function settleSeoDraftSpend(
  reservation: NonNullable<Awaited<ReturnType<typeof reserveSeoDraftSpend>>>,
  usage: { input_tokens: number; output_tokens: number } | undefined,
): Promise<void> {
  if (
    !usage ||
    !Number.isSafeInteger(usage.input_tokens) ||
    usage.input_tokens < 0 ||
    !Number.isSafeInteger(usage.output_tokens) ||
    usage.output_tokens < 0 ||
    usage.input_tokens > reservation.contextTokens ||
    usage.output_tokens > reservation.maxOutputTokens
  ) {
    console.error(
      "[SEO_DRAFT_BUDGET] Missing or invalid usage; reservation retained",
    );
    return;
  }
  const actualMicros = tokenCost(
    usage.input_tokens,
    usage.output_tokens,
    reservation.inputRate,
    reservation.outputRate,
  );
  if (actualMicros === null || actualMicros > reservation.reservedMicros) {
    console.error(
      "[SEO_DRAFT_BUDGET] Usage exceeds reservation; reservation retained",
    );
    return;
  }
  try {
    await prisma.$transaction(
      async (transaction) => {
        const event = await transaction.analytics.findUnique({
          where: { id: reservation.id },
          select: { eventName: true, eventData: true },
        });
        if (!event || event.eventName !== SEO_SPEND_EVENT)
          throw new Error("MissingSeoSpendRecord");
        const record = parseSeoSpendRecord(event.eventData);
        if (
          record.settledAt !== null ||
          record.reservedMicros !== reservation.reservedMicros
        ) {
          throw new Error("InvalidSeoSpendSettlement");
        }
        await transaction.analytics.update({
          where: { id: reservation.id },
          data: {
            eventData: {
              ...record,
              actualMicros,
              inputTokens: usage.input_tokens,
              outputTokens: usage.output_tokens,
              settledAt: new Date().toISOString(),
            },
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    const errorType =
      error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
        ? error.name
        : "Error";
    console.error(
      "[SEO_DRAFT_BUDGET] Settlement failed; reservation retained",
      errorType,
    );
  }
}
