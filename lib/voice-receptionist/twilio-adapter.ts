import { createHmac, timingSafeEqual } from "node:crypto";

// This adapter is not connected to a public webhook or a live call service.
export function verifyTwilioFormSignature(
  trustedUrl: string,
  body: URLSearchParams,
  signature: string,
  authToken: string,
): boolean {
  if (!trustedUrl || !signature || !authToken) return false;
  let url: URL;
  try {
    url = new URL(trustedUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) return false;
  if (!/^[A-Za-z0-9+/]{27}=$/.test(signature)) return false;

  const names = Array.from(new Set(body.keys())).sort();
  let payload = trustedUrl;
  for (const name of names) {
    for (const value of Array.from(new Set(body.getAll(name))).sort()) {
      payload += name + value;
    }
  }
  const expected = createHmac("sha1", authToken).update(payload).digest();
  const provided = Buffer.from(signature, "base64");
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}
