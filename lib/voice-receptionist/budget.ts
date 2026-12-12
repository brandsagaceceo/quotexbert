import { createHmac } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { isVoiceAdminStorageAvailable } from "@/lib/voice-receptionist/admin-settings";

const EVENT = "voice_receptionist_spend_reservation";

interface BudgetRecord {
  reservedUsdMicros: number;
  actualUsdMicros: number | null;
  settledAt: string | null;
  streamClaimedAt: string | null;
}

interface BudgetEntry {
  id: string;
  timestamp: Date;
  eventData: unknown;
}

function nonnegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function parseRecord(value: unknown): BudgetRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("InvalidVoiceBudgetRecord");
  const record = value as Record<string, unknown>;
  const streamClaimedAt = record.streamClaimedAt === undefined ? null : record.streamClaimedAt;
  if (
    !nonnegativeInteger(record.reservedUsdMicros) || record.reservedUsdMicros === 0 ||
    !(streamClaimedAt === null || (typeof streamClaimedAt === "string" && Number.isFinite(Date.parse(streamClaimedAt))))
  ) throw new Error("InvalidVoiceBudgetRecord");
  if (record.actualUsdMicros === null && record.settledAt === null) {
    return { reservedUsdMicros: record.reservedUsdMicros, actualUsdMicros: null, settledAt: null, streamClaimedAt };
  }
  if (nonnegativeInteger(record.actualUsdMicros) && typeof record.settledAt === "string" &&
      Number.isFinite(Date.parse(record.settledAt))) {
    return { reservedUsdMicros: record.reservedUsdMicros, actualUsdMicros: record.actualUsdMicros, settledAt: record.settledAt, streamClaimedAt };
  }
  throw new Error("InvalidVoiceBudgetRecord");
}

export function summarizeVoiceBudget(entries: BudgetEntry[], limit: number, now: Date) {
  if (!nonnegativeInteger(limit) || limit === 0 || !Number.isFinite(now.getTime())) {
    throw new Error("InvalidVoiceBudgetConfiguration");
  }
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  let heldUsdMicros = 0;
  let actualUsdMicros = 0;
  let unresolvedCount = 0;
  let exceededCount = 0;
  for (const entry of entries) {
    const data = parseRecord(entry.eventData);
    if (!(entry.timestamp instanceof Date) || !Number.isFinite(entry.timestamp.getTime()) || entry.timestamp > now) {
      throw new Error("InvalidVoiceBudgetTimestamp");
    }
    const settledAt = data.settledAt ? new Date(data.settledAt) : null;
    if (settledAt && (settledAt < entry.timestamp || settledAt > now)) throw new Error("InvalidVoiceBudgetTimestamp");
    const claimedAt = data.streamClaimedAt ? new Date(data.streamClaimedAt) : null;
    if (claimedAt && (claimedAt < entry.timestamp || claimedAt > now || (settledAt && claimedAt > settledAt))) {
      throw new Error("InvalidVoiceBudgetTimestamp");
    }
    if (settledAt && entry.timestamp < monthStart && settledAt < monthStart) continue;
    if (!settledAt) unresolvedCount++;
    if (data.actualUsdMicros !== null && data.actualUsdMicros > data.reservedUsdMicros) exceededCount++;
    heldUsdMicros += Math.max(data.reservedUsdMicros, data.actualUsdMicros ?? 0);
    if (settledAt && settledAt >= monthStart && data.actualUsdMicros !== null) {
      actualUsdMicros += data.actualUsdMicros;
    }
    if (!Number.isSafeInteger(heldUsdMicros) || !Number.isSafeInteger(actualUsdMicros)) {
      throw new Error("VoiceBudgetOverflow");
    }
  }
  return {
    limitUsdMicros: limit,
    heldUsdMicros,
    actualUsdMicros,
    remainingUsdMicros: Math.max(0, limit - heldUsdMicros),
    unresolvedCount,
    exceededCount,
  };
}

function reservationId(callSid: string): string {
  const key = process.env.VOICE_RECEPTIONIST_CALL_HASH_KEY;
  if (!/^CA[a-fA-F0-9]{32}$/.test(callSid) || !key || !/^[a-f0-9]{64}$/i.test(key)) {
    throw new Error("InvalidVoiceBudgetIdentity");
  }
  return `voice-budget-${createHmac("sha256", key).update(callSid).digest("hex")}`;
}

export async function getVoiceCallBudget() {
  if (!isVoiceAdminStorageAvailable()) throw new Error("Voice preview budget is disabled.");
  return prisma.$transaction(async (transaction) => {
    const settings = await transaction.voiceReceptionistSettings.findUnique({
      where: { id: "default" }, select: { monthlyBudgetUsdMicros: true, enabled: true },
    });
    if (!settings || settings.enabled) throw new Error("InvalidVoiceBudgetConfiguration");
    const entries = await transaction.analytics.findMany({
      where: { eventName: EVENT }, select: { id: true, timestamp: true, eventData: true },
    });
    return summarizeVoiceBudget(entries, settings.monthlyBudgetUsdMicros, new Date());
  }, { isolationLevel: "Serializable" });
}

/**
 * The amount must be a verified conservative upper bound for all provider
 * charges. This preview-only ledger is not connected to a live call gateway.
 */
export async function reserveVoiceCallBudget(callSid: string, maximumUsdMicros: number) {
  if (!isVoiceAdminStorageAvailable()) throw new Error("Voice preview budget is disabled.");
  if (!nonnegativeInteger(maximumUsdMicros) || maximumUsdMicros === 0) throw new Error("InvalidVoiceBudgetAmount");
  const id = reservationId(callSid);
  return prisma.$transaction(async (transaction) => {
    const settings = await transaction.voiceReceptionistSettings.findUnique({
      where: { id: "default" }, select: { monthlyBudgetUsdMicros: true, enabled: true },
    });
    if (!settings || settings.enabled) throw new Error("InvalidVoiceBudgetConfiguration");
    const entries = await transaction.analytics.findMany({
      where: { eventName: EVENT }, select: { id: true, timestamp: true, eventData: true },
    });
    if (entries.some((entry) => entry.id === id)) return { reserved: false, reason: "duplicate" } as const;
    const budget = summarizeVoiceBudget(entries, settings.monthlyBudgetUsdMicros, new Date());
    if (maximumUsdMicros > budget.remainingUsdMicros) return { reserved: false, reason: "budget" } as const;
    await transaction.analytics.create({
      data: {
        id, eventName: EVENT,
        eventData: { reservedUsdMicros: maximumUsdMicros, actualUsdMicros: null, settledAt: null, streamClaimedAt: null },
      },
    });
    return { reserved: true, reservationId: id } as const;
  }, { isolationLevel: "Serializable" });
}

export async function claimVoiceCallBudget(id: string, callSid: string) {
  if (!isVoiceAdminStorageAvailable()) throw new Error("Voice preview budget is disabled.");
  if (reservationId(callSid) !== id) throw new Error("InvalidVoiceBudgetIdentity");
  return prisma.$transaction(async (transaction) => {
    const entry = await transaction.analytics.findUnique({
      where: { id }, select: { eventName: true, eventData: true, timestamp: true },
    });
    if (!entry || entry.eventName !== EVENT) throw new Error("MissingVoiceBudgetReservation");
    const record = parseRecord(entry.eventData);
    if (record.settledAt !== null || record.streamClaimedAt !== null) return false;
    const now = new Date();
    if (entry.timestamp > now) throw new Error("InvalidVoiceBudgetTimestamp");
    await transaction.analytics.update({
      where: { id }, data: { eventData: { ...record, streamClaimedAt: now.toISOString() } },
    });
    return true;
  }, { isolationLevel: "Serializable" });
}

export async function settleVoiceCallBudget(id: string, actualUsdMicros: number) {
  if (!isVoiceAdminStorageAvailable()) throw new Error("Voice preview budget is disabled.");
  if (!/^voice-budget-[a-f0-9]{64}$/.test(id) || !nonnegativeInteger(actualUsdMicros)) {
    throw new Error("InvalidVoiceBudgetSettlement");
  }
  return prisma.$transaction(async (transaction) => {
    const entry = await transaction.analytics.findUnique({
      where: { id }, select: { eventName: true, eventData: true, timestamp: true },
    });
    if (!entry || entry.eventName !== EVENT) throw new Error("MissingVoiceBudgetReservation");
    const record = parseRecord(entry.eventData);
    if (record.settledAt !== null) throw new Error("VoiceBudgetAlreadySettled");
    const now = new Date();
    if (entry.timestamp > now) throw new Error("InvalidVoiceBudgetTimestamp");
    await transaction.analytics.update({
      where: { id },
      data: { eventData: { ...record, actualUsdMicros, settledAt: now.toISOString() } },
    });
    return { exceededReservation: actualUsdMicros > record.reservedUsdMicros };
  }, { isolationLevel: "Serializable" });
}
