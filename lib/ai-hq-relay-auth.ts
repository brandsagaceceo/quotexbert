import {
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";

export const AI_HQ_RELAY_HEADERS = {
  timestamp: "x-ai-hq-timestamp",
  nonce: "x-ai-hq-nonce",
  signature: "x-ai-hq-signature",
} as const;

const MAX_CLOCK_SKEW_SECONDS = 300;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function bodyDigest(body: string): string {
  return createHash("sha256").update(body, "utf8").digest("hex");
}

function canonicalRequest(
  method: string,
  pathAndQuery: string,
  timestamp: string,
  nonce: string,
  body: string,
): string {
  return [
    method.toUpperCase(),
    pathAndQuery,
    timestamp,
    nonce,
    bodyDigest(body),
  ].join("\n");
}

export function signAiHqRelayRequest(
  secret: string,
  method: string,
  pathAndQuery: string,
  timestamp: string,
  nonce: string,
  body: string,
): string {
  return createHmac("sha256", secret)
    .update(canonicalRequest(method, pathAndQuery, timestamp, nonce, body))
    .digest("hex");
}

export function verifyAiHqRelayRequest(
  request: Request,
  body: string,
  nowMs = Date.now(),
): { authorized: true; nonce: string; expiresAt: Date } | {
  authorized: false;
  configurationMissing?: boolean;
} {
  const secret = process.env.AI_HQ_RELAY_SHARED_SECRET?.trim();
  if (!secret || secret.length < 32) {
    return { authorized: false, configurationMissing: true };
  }

  const timestamp = request.headers.get(AI_HQ_RELAY_HEADERS.timestamp) ?? "";
  const nonce = request.headers.get(AI_HQ_RELAY_HEADERS.nonce) ?? "";
  const signature = request.headers.get(AI_HQ_RELAY_HEADERS.signature) ?? "";
  if (!/^\d{10}$/.test(timestamp) || !UUID_PATTERN.test(nonce) || !/^[0-9a-f]{64}$/i.test(signature)) {
    return { authorized: false };
  }

  const timestampSeconds = Number(timestamp);
  if (
    !Number.isSafeInteger(timestampSeconds) ||
    Math.abs(Math.floor(nowMs / 1000) - timestampSeconds) > MAX_CLOCK_SKEW_SECONDS
  ) {
    return { authorized: false };
  }

  const url = new URL(request.url);
  const expected = signAiHqRelayRequest(
    secret,
    request.method,
    `${url.pathname}${url.search}`,
    timestamp,
    nonce,
    body,
  );
  const suppliedBytes = Buffer.from(signature, "hex");
  const expectedBytes = Buffer.from(expected, "hex");
  if (
    suppliedBytes.length !== expectedBytes.length ||
    !timingSafeEqual(suppliedBytes, expectedBytes)
  ) {
    return { authorized: false };
  }

  return {
    authorized: true,
    nonce,
    expiresAt: new Date(nowMs + MAX_CLOCK_SKEW_SECONDS * 1000),
  };
}
