import { createHmac, timingSafeEqual } from "node:crypto";
import { areContractorCustomerAppointmentsEnabled } from "@/lib/job-appointments/flags";

type ConfirmationToken = { appointmentId: string; revision: number; expiresAt: number };
const TTL_MS = 24 * 60 * 60 * 1000;

export function isCustomerConfirmationRevisionReady(): boolean {
  return process.env.CONTRACTOR_CUSTOMER_CONFIRMATION_DATABASE_READY === "true";
}

function getSecret(): Buffer | null {
  const secret = process.env.CONTRACTOR_CUSTOMER_CONFIRMATION_SECRET;
  return secret && /^[a-f0-9]{64}$/i.test(secret) ? Buffer.from(secret, "hex") : null;
}

export function areCustomerConfirmationLinksEnabled(): boolean {
  return areContractorCustomerAppointmentsEnabled() &&
    isCustomerConfirmationRevisionReady() &&
    process.env.CONTRACTOR_CUSTOMER_CONFIRMATION_ENABLED === "true" &&
    process.env.CONTRACTOR_CUSTOMER_CONFIRMATION_RATE_LIMIT_READY === "true" &&
    getSecret() !== null;
}

export function createCustomerConfirmationToken(appointmentId: string, revision: number, startsAt: Date, now = Date.now()): string {
  const secret = getSecret();
  if (!secret || !appointmentId || appointmentId.length > 200 || !Number.isSafeInteger(revision) || revision < 0 ||
      !Number.isFinite(startsAt.getTime()) || startsAt.getTime() <= now) throw new Error("INVALID_CONFIRMATION_TOKEN_INPUT");
  const payload = Buffer.from(JSON.stringify({ appointmentId, revision, expiresAt: Math.min(now + TTL_MS, startsAt.getTime()) })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function readCustomerConfirmationToken(token: unknown, now = Date.now()): ConfirmationToken | null {
  const secret = getSecret();
  if (!secret || typeof token !== "string" || token.length > 1024 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [encoded, supplied] = token.split(".");
  if (!encoded || !supplied) return null;
  const expected = createHmac("sha256", secret).update(encoded).digest();
  const signature = Buffer.from(supplied, "base64url");
  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return null;
  try {
    const data: unknown = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const input = data as Record<string, unknown>;
    if (typeof input.appointmentId !== "string" || !input.appointmentId || input.appointmentId.length > 200 ||
        typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 0 ||
        typeof input.expiresAt !== "number" || !Number.isSafeInteger(input.expiresAt) ||
        input.expiresAt <= now || input.expiresAt > now + TTL_MS) return null;
    return { appointmentId: input.appointmentId, revision: input.revision, expiresAt: input.expiresAt };
  } catch { return null; }
}
