import { isApprovedAmazonCaUrl } from "@/lib/inspiration/safety";

export function isValidAmazonCanadaTag(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/.test(value);
}

export function buildAmazonCanadaProductLink(
  destination: string,
  tag: string,
): string | null {
  if (!isApprovedAmazonCaUrl(destination) || !isValidAmazonCanadaTag(tag))
    return null;
  const url = new URL(destination);
  const match = url.pathname.match(/^\/(?:dp|gp\/product)\/([A-Z0-9]{10})\/?$/i);
  if (!match?.[1]) return null;
  const link = new URL(`https://www.amazon.ca/dp/${match[1].toUpperCase()}`);
  link.searchParams.set("tag", tag);
  return link.toString();
}
