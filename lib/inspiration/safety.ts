export type ContactContentIssue =
  | "email"
  | "phone"
  | "link"
  | "address"
  | "contact_request"
  | "social_handle"
  | "markup";

const EMAIL_PATTERN =
  /(?:^|[\s([{])[\w.!#$%&'*+/=?^_`{|}~-]+(?:\s*(?:@|\[at\]|\(at\)|\bat\b)\s*)[\w-]+(?:\s*(?:\.|\[dot\]|\(dot\)|\bdot\b)\s*[\w-]+)+(?:$|[\s)\]},!?])/i;
const PHONE_PATTERN =
  /(?:\+?1[\s().-]*)?(?:\(?[2-9]\d{2}\)?[\s.-]*){2}[2-9]\d{3}\b/;
const LINK_PATTERN =
  /(?:https?:\/\/|www\s*\.|(?:[a-z0-9-]+\s*(?:\.|\[dot\]|\(dot\)|\bdot\b)\s*)+(?:com|ca|net|org|io|co|me|biz|info)\b)/i;
const STREET_ADDRESS_PATTERN =
  /\b\d{1,6}\s+[\p{L}\d.'-]+(?:\s+[\p{L}\d.'-]+){0,4}\s+(?:street|st|avenue|ave|road|rd|drive|dr|lane|ln|court|ct|crescent|cr|boulevard|blvd|way|place|pl)\b/iu;
const CANADIAN_POSTAL_CODE_PATTERN =
  /\b[abceghj-nprstvxy]\d[abceghj-nprstv-z]\s?\d[abceghj-nprstv-z]\d\b/i;
const CONTACT_REQUEST_PATTERN =
  /\b(?:call|text|message|dm|email|whatsapp|reach|contact|find)\s+(?:me|us|my|our|them|the owner|the homeowner)\b|\b(?:send|share)\s+(?:me|us)\s+(?:your|their)?\s*(?:number|phone|email|address|contact)\b|\b(?:contact|reach)\s+(?:me|us)\s+(?:at|through|via)\b|\blink\s+in\s+(?:my|our)\s+bio\b/i;
const SOCIAL_HANDLE_PATTERN =
  /(?:^|\s)@[a-z0-9_.-]{2,}\b|\b(?:instagram|facebook|tiktok|snapchat|telegram|whatsapp)\s*(?:handle|username|me|us)\b/i;

export function findContactContentIssue(
  value: string,
): ContactContentIssue | null {
  const normalized = value
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\[\s*at\s*\]|\(\s*at\s*\)/gi, "@")
    .replace(/\[\s*dot\s*\]|\(\s*dot\s*\)/gi, ".")
    .replace(/\s+\bat\b\s+/gi, "@")
    .replace(/\s+\bdot\b\s+/gi, ".");

  if (/[<>]/.test(normalized) || /\]\s*\(/.test(normalized)) return "markup";
  if (EMAIL_PATTERN.test(normalized)) return "email";
  if (PHONE_PATTERN.test(normalized)) return "phone";
  if (LINK_PATTERN.test(normalized)) return "link";
  if (
    STREET_ADDRESS_PATTERN.test(normalized) ||
    CANADIAN_POSTAL_CODE_PATTERN.test(normalized)
  ) {
    return "address";
  }
  if (CONTACT_REQUEST_PATTERN.test(normalized)) return "contact_request";
  if (SOCIAL_HANDLE_PATTERN.test(normalized)) return "social_handle";
  return null;
}

export function isSafeInspirationText(value: string): boolean {
  return findContactContentIssue(value) === null;
}

export function isApprovedAmazonCaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (url.hostname === "amazon.ca" || url.hostname === "www.amazon.ca") &&
      url.pathname.startsWith("/")
    );
  } catch {
    return false;
  }
}

export function isApprovedAmazonTrackingUrl(value: string): boolean {
  if (!isApprovedAmazonCaUrl(value)) return false;
  return Boolean(new URL(value).searchParams.get("tag")?.trim());
}

export function normalizeInspirationSlug(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
}
