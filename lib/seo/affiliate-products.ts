import { AMAZON_ASSOCIATE_DISCLOSURE } from "@/lib/inspiration/constants";

export interface ApprovedAffiliateProduct {
  id: string;
  name: string;
  category: string;
  url: string;
  merchant: string;
  affiliate: boolean;
}

// Populate only after merchant approval and verification of the destination URL and tracking.
export const APPROVED_AFFILIATE_PRODUCTS: readonly ApprovedAffiliateProduct[] =
  [];

export const AFFILIATE_DISCLOSURE = AMAZON_ASSOCIATE_DISCLOSURE;

export const CATALOGUE_SELECTION_ACTION = "catalogue_selection_mode";
export const CATALOGUE_GUIDE_SLOT_PREFIX = "catalogue-guide-v1-";

export function parseCatalogueSelectionMode(detail: string | null): "manual" | "automatic" {
  let value: unknown;
  try {
    value = JSON.parse(detail || "");
  } catch {
    throw new Error("INVALID_CATALOGUE_SELECTION_MODE");
  }
  if (
    !value ||
    typeof value !== "object" ||
    !("mode" in value) ||
    (value.mode !== "manual" && value.mode !== "automatic")
  ) throw new Error("INVALID_CATALOGUE_SELECTION_MODE");
  return value.mode;
}

export function getApprovedAffiliateProducts(ids: string[]) {
  const requested = new Set(ids);
  return APPROVED_AFFILIATE_PRODUCTS.filter((product) =>
    requested.has(product.id),
  );
}
