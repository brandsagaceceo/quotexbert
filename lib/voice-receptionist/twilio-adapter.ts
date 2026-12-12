import twilio from "twilio";

// This adapter is not connected to a public webhook or a live call service.
export function verifyTwilioFormSignature(
  trustedUrl: string,
  body: URLSearchParams,
  signature: string,
  authToken: string,
  algorithm: "HMAC_SHA1" | "HMAC_SHA256" = "HMAC_SHA1",
): boolean {
  if (!trustedUrl || !signature || !authToken) return false;
  let url: URL;
  try {
    url = new URL(trustedUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) return false;
  const signaturePattern = algorithm === "HMAC_SHA256"
    ? /^[A-Za-z0-9+/]{43}=$/
    : /^[A-Za-z0-9+/]{27}=$/;
  if (!signaturePattern.test(signature)) return false;

  const params: Record<string, string | string[]> = Object.create(null);
  for (const name of new Set(body.keys())) {
    const values = body.getAll(name);
    params[name] = values.length === 1 && values[0] !== undefined ? values[0] : values;
  }
  return twilio.validateRequest(authToken, signature, trustedUrl, params, algorithm);
}
