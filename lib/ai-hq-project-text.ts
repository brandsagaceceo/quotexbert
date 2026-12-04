const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_PATTERN =
  /(?<!\d)(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g;
const POSTAL_CODE_PATTERN = /\b[A-Z]\d[A-Z][ -]?\d[A-Z]\d\b/gi;
const STREET_ADDRESS_PATTERN =
  /\b\d{1,6}\s+(?:[A-Z0-9.'-]+\s+){0,5}(?:STREET|ST|AVENUE|AVE|ROAD|RD|DRIVE|DR|BOULEVARD|BLVD|COURT|CT|CRESCENT|CRES|LANE|LN|TRAIL|TRL|PARKWAY|PKWY|PLACE|PL|TERRACE|TER)\b(?:\s*(?:UNIT|APT|SUITE|#)\s*[A-Z0-9-]+)?/gi;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function redactAiHqProjectText(
  value: string,
  accountNames: Array<string | null | undefined>,
): string {
  let redacted = value;
  for (const name of new Set(accountNames.map((item) => item?.trim()).filter(Boolean))) {
    if (name && name.length >= 2) {
      redacted = redacted.replace(
        new RegExp(`\\b${escapeRegExp(name)}\\b`, "gi"),
        "[name removed]",
      );
    }
  }

  return redacted
    .replace(EMAIL_PATTERN, "[email removed]")
    .replace(PHONE_PATTERN, "[phone removed]")
    .replace(POSTAL_CODE_PATTERN, "[postal code removed]")
    .replace(STREET_ADDRESS_PATTERN, "[address removed]")
    .trim();
}
