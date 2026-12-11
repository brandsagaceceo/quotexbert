import { createHash, randomBytes } from "node:crypto";

export function createPrivateCustomerToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashPrivateCustomerToken(token), expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) };
}

export function hashPrivateCustomerToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
