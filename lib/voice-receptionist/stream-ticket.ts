import { createHmac, timingSafeEqual } from "node:crypto";
import type { ReceptionistRole } from "@/lib/voice-receptionist/receptionist";

export interface VoiceStreamTicket {
  callSid: string;
  role: ReceptionistRole;
  reservationId: string;
  issuedAt: number;
  expiresAt: number;
  deadlineAt: number;
}

export type VoiceConsentChallenge = Omit<VoiceStreamTicket, "role">;

function validKey(key: string) {
  return /^[a-f0-9]{64}$/i.test(key);
}

function validBase(value: unknown, fields: number, ttlMs: number): value is VoiceConsentChallenge {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const ticket = value as Record<string, unknown>;
  return Object.keys(ticket).length === fields &&
    typeof ticket.callSid === "string" && /^CA[a-fA-F0-9]{32}$/.test(ticket.callSid) &&
    typeof ticket.reservationId === "string" && /^voice-budget-[a-f0-9]{64}$/.test(ticket.reservationId) &&
    typeof ticket.issuedAt === "number" && Number.isSafeInteger(ticket.issuedAt) && ticket.issuedAt >= 0 &&
    typeof ticket.expiresAt === "number" && Number.isSafeInteger(ticket.expiresAt) &&
    typeof ticket.deadlineAt === "number" && Number.isSafeInteger(ticket.deadlineAt) &&
    ticket.expiresAt > ticket.issuedAt && ticket.expiresAt - ticket.issuedAt <= ttlMs &&
    ticket.deadlineAt >= ticket.expiresAt && ticket.deadlineAt - ticket.issuedAt <= 3600000;
}

function validTicket(value: unknown): value is VoiceStreamTicket {
  if (!validBase(value, 6, 60000)) return false;
  return "role" in value && (value.role === "homeowner" || value.role === "contractor");
}

function sign(payload: string, key: string, purpose: "stream" | "consent"): Buffer {
  return createHmac("sha256", Buffer.from(key, "hex"))
    .update(`quotexbert-voice-${purpose}-v1.`)
    .update(payload)
    .digest();
}

function encode(value: object, key: string, purpose: "stream" | "consent"): string {
  const payload = Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
  return `${payload}.${sign(payload, key, purpose).toString("base64url")}`;
}

function decode(token: string, key: string, purpose: "stream" | "consent"): unknown {
  if (typeof token !== "string" || !validKey(key) || token.length > 1024) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, encodedSignature] = parts;
  if (!payload || !encodedSignature || !/^[A-Za-z0-9_-]+$/.test(payload) ||
      !/^[A-Za-z0-9_-]{43}$/.test(encodedSignature)) return null;
  const signature = Buffer.from(encodedSignature, "base64url");
  const expected = sign(payload, key, purpose);
  if (signature.length !== expected.length || signature.toString("base64url") !== encodedSignature ||
      !timingSafeEqual(signature, expected)) return null;
  try {
    const data = Buffer.from(payload, "base64url");
    if (data.toString("base64url") !== payload) return null;
    return JSON.parse(data.toString("utf8"));
  } catch {
    return null;
  }
}

export function createVoiceStreamTicket(
  input: Omit<VoiceStreamTicket, "expiresAt">,
  key: string,
): string {
  const ticket: VoiceStreamTicket = {
    ...input,
    expiresAt: Math.min(input.issuedAt + 60000, input.deadlineAt),
  };
  if (!validKey(key) || !validTicket(ticket)) throw new Error("InvalidVoiceStreamTicket");
  return encode(ticket, key, "stream");
}

export function verifyVoiceStreamTicket(token: string, key: string, now: number): VoiceStreamTicket | null {
  if (!Number.isSafeInteger(now) || now < 0) return null;
  const value = decode(token, key, "stream");
  if (!validTicket(value) || now < value.issuedAt || now >= value.expiresAt || now >= value.deadlineAt) return null;
  return value;
}

export function createVoiceConsentChallenge(
  input: Omit<VoiceConsentChallenge, "expiresAt">,
  key: string,
): string {
  const challenge: VoiceConsentChallenge = {
    ...input,
    expiresAt: Math.min(input.issuedAt + 180000, input.deadlineAt),
  };
  if (!validKey(key) || !validBase(challenge, 5, 180000)) throw new Error("InvalidVoiceConsentChallenge");
  return encode(challenge, key, "consent");
}

export function verifyVoiceConsentChallenge(token: string, key: string, now: number): VoiceConsentChallenge | null {
  if (!Number.isSafeInteger(now) || now < 0) return null;
  const value = decode(token, key, "consent");
  if (!validBase(value, 5, 180000) || now < value.issuedAt || now >= value.expiresAt || now >= value.deadlineAt) return null;
  return value;
}
