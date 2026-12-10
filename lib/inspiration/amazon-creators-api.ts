import { isApprovedAmazonTrackingUrl } from "@/lib/inspiration/safety";
import { isValidAmazonCanadaTag } from "@/lib/inspiration/amazon-associates";

const TOKEN_URL = "https://api.amazon.com/auth/o2/token";
const ITEMS_URL = "https://creatorsapi.amazon/catalog/v1/getItems";
const ASIN = /^[A-Z0-9]{10}$/;

export function isAmazonCreatorsLookupEnabled(): boolean {
  // Enabling requires approved access, content rights and bounded usage controls.
  return false;
}

export async function lookupAmazonCanadaItem(
  asin: string,
  tag: string,
  credentials: { clientId: string; clientSecret: string },
  request: typeof fetch = fetch,
): Promise<{ asin: string; name: string; trackingUrl: string }> {
  if (!ASIN.test(asin) || !isValidAmazonCanadaTag(tag) || !credentials.clientId.trim() || !credentials.clientSecret.trim())
    throw new Error("AMAZON_LOOKUP_CONFIGURATION_INVALID");

  const tokenResponse = await request(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      scope: "creatorsapi::default",
    }),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!tokenResponse.ok) throw new Error("AMAZON_TOKEN_REQUEST_FAILED");
  const token: unknown = await tokenResponse.json();
  if (!isRecord(token) || typeof token.access_token !== "string" || !token.access_token)
    throw new Error("AMAZON_TOKEN_RESPONSE_INVALID");

  const response = await request(ITEMS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token.access_token}`,
      "Content-Type": "application/json",
      "x-marketplace": "www.amazon.ca",
    },
    body: JSON.stringify({
      itemIds: [asin],
      itemIdType: "ASIN",
      marketplace: "www.amazon.ca",
      partnerTag: tag,
      resources: ["itemInfo.title"],
    }),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("AMAZON_ITEM_REQUEST_FAILED");
  const data: unknown = await response.json();
  if (!isRecord(data) || !isRecord(data.itemsResult) || !Array.isArray(data.itemsResult.items))
    throw new Error("AMAZON_ITEM_NOT_FOUND");
  const item: unknown = data.itemsResult.items.find(
    (candidate: unknown) => isRecord(candidate) && candidate.asin === asin,
  );
  if (
    !isRecord(item) ||
    !isRecord(item.itemInfo) ||
    !isRecord(item.itemInfo.title) ||
    typeof item.itemInfo.title.displayValue !== "string" ||
    !item.itemInfo.title.displayValue.trim() ||
    item.itemInfo.title.displayValue.length > 500 ||
    typeof item.detailPageURL !== "string" ||
    !isApprovedAmazonTrackingUrl(item.detailPageURL) ||
    new URL(item.detailPageURL).searchParams.getAll("tag").length !== 1 ||
    new URL(item.detailPageURL).searchParams.get("tag") !== tag ||
    !new RegExp(`^/(?:dp|gp/product)/${asin}/?$`, "i").test(new URL(item.detailPageURL).pathname)
  ) throw new Error("AMAZON_ITEM_RESPONSE_INVALID");

  return {
    asin,
    name: item.itemInfo.title.displayValue.trim(),
    trackingUrl: item.detailPageURL,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
