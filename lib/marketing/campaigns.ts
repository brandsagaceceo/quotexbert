import { isSafeInspirationProduct, isSafeInspirationText } from "@/lib/inspiration/safety";
import { isInspirationFeedEnabled } from "@/lib/inspiration/feature-flags";
import { isSeoPublishingSchemaReady } from "@/lib/seo/feature-flags";
import { blogPostMetadata } from "@/app/blog/blog-metadata";
import { MARKETING_AUDIENCES, MARKETING_BUSINESS_CATEGORIES, MARKETING_PLACEMENTS, marketingRecordsAvailable } from "@/lib/marketing/inquiries";

export const MARKETING_CAMPAIGN_TYPES = [
  "affiliate", "sponsored_article", "local_business", "supplier",
  "manufacturer", "retailer", "equipment_rental", "workwear",
] as const;
export type MarketingPlacement = typeof MARKETING_PLACEMENTS[number];

export function marketingCampaignRecordsAvailable(): boolean {
  return marketingRecordsAvailable() && process.env.MARKETING_CAMPAIGNS_DATABASE_READY === "true";
}

export function marketingAdsEnabled(): boolean {
  return process.env.MARKETING_ADS_ENABLED === "true" &&
    marketingCampaignRecordsAvailable() &&
    (process.env.VERCEL_ENV === "production"
      ? process.env.MARKETING_ADS_LIVE_APPROVED === "true"
      : process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true");
}

function allowed(value: unknown, values: readonly string[]): value is string {
  return typeof value === "string" && values.includes(value);
}
function requiredText(value: unknown, limit: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result && result.length <= limit ? result : null;
}

export function parseCampaignDraft(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const inquiryId = requiredText(data.inquiryId, 100);
  const imageId = requiredText(data.imageId, 100);
  const articleId = requiredText(data.articleId, 100);
  const productId = data.productId === "" ? null : requiredText(data.productId, 100);
  const title = requiredText(data.title, 120);
  const description = requiredText(data.description, 500);
  const specialty = data.specialty === "" ? null : requiredText(data.specialty, 80);
  const startsAt = requiredText(data.startsAt, 30);
  const endsAt = requiredText(data.endsAt, 30);
  const placements = data.placements;
  if (!inquiryId || !imageId || !articleId || !title || !description ||
      !allowed(data.kind, MARKETING_CAMPAIGN_TYPES) ||
      !allowed(data.audience, MARKETING_AUDIENCES) ||
      (data.productId !== "" && !productId) ||
      (data.kind === "affiliate" && !productId) ||
      (data.specialty !== "" && !specialty) ||
      ![title, description, specialty || ""].every(isSafeInspirationText) ||
      !Array.isArray(placements) || placements.length === 0 ||
      placements.length > MARKETING_PLACEMENTS.length ||
      !placements.every((item) => allowed(item, MARKETING_PLACEMENTS)) ||
      new Set(placements).size !== placements.length ||
      !startsAt || !endsAt ||
      !/^\d{4}-\d{2}-\d{2}$/.test(startsAt) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endsAt)) return null;
  const start = new Date(`${startsAt}T00:00:00.000Z`);
  const end = new Date(`${endsAt}T23:59:59.999Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) ||
      start.toISOString().slice(0, 10) !== startsAt || end.toISOString().slice(0, 10) !== endsAt ||
      end <= start) return null;
  return { inquiryId, imageId, articleId, productId, title, description, specialty,
    kind: data.kind, audience: data.audience, placements: JSON.stringify(placements), startsAt: start, endsAt: end };
}

export type CampaignEligibility = {
  kind: string; title: string; description: string; placements: string; audience: string;
  specialty: string | null; status: string; enabled: boolean; startsAt: Date; endsAt: Date;
  approvedAt: Date | null; approvedBy: string | null; inquiryId: string; articleId: string;
  inquiry: { businessCategory: string; status: string };
  image: { inquiryId: string; reviewStatus: string } | null;
  article: { id: string; slug: string; content: string; status: string; approvedAt: Date | null; publishedAt: Date | null; affiliateProducts: { productId: string }[] };
  productId: string | null;
  product: null | {
    active: boolean; editorialStatus: string; verificationStatus: string;
    name: string; merchant: string; category: string; description: string;
    trackingUrl: string; destinationUrl: string;
    articles: { articleId: string }[];
  };
};

export function isCampaignContentApproved(campaign: CampaignEligibility, now: Date): boolean {
  if (!allowed(campaign.kind, MARKETING_CAMPAIGN_TYPES) ||
      !allowed(campaign.inquiry.businessCategory, MARKETING_BUSINESS_CATEGORIES) ||
      !["reviewing", "contacted"].includes(campaign.inquiry.status) ||
      !campaign.image || campaign.image.inquiryId !== campaign.inquiryId || campaign.image.reviewStatus !== "approved" ||
      campaign.article.id !== campaign.articleId || campaign.article.status !== "published" ||
      !campaign.article.approvedAt || !campaign.article.publishedAt || campaign.article.publishedAt > now ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(campaign.article.slug) ||
      Object.prototype.hasOwnProperty.call(blogPostMetadata, campaign.article.slug) ||
      ![campaign.title, campaign.description, campaign.specialty || ""].every(isSafeInspirationText)) return false;
  if (campaign.kind === "affiliate") {
    const product = campaign.product;
    if (!isInspirationFeedEnabled() || !isSeoPublishingSchemaReady() ||
        !campaign.productId || !campaign.article.affiliateProducts.some((item) => item.productId === campaign.productId) ||
        !product || !product.active || product.editorialStatus !== "approved" ||
        product.verificationStatus !== "verified" || !isSafeInspirationProduct(product) ||
        !product.articles.some((item) => item.articleId === campaign.articleId)) return false;
  } else if (!/^\s*(?:\*\*)?Sponsored (?:article|content)(?:\*\*)?(?:[.:!\s]|$)/i.test(campaign.article.content)) {
    return false;
  }
  return true;
}

export function isEligibleCampaign(campaign: CampaignEligibility, placement: MarketingPlacement, audience: "contractors" | "homeowners" | "unknown", specialty: string | null, now: Date): boolean {
  let placements: unknown;
  try { placements = JSON.parse(campaign.placements); } catch { return false; }
  return marketingAdsEnabled() &&
    campaign.status === "approved" && campaign.enabled && Boolean(campaign.approvedAt && campaign.approvedBy) &&
    campaign.startsAt <= now && campaign.endsAt > now &&
    isCampaignContentApproved(campaign, now) &&
    Array.isArray(placements) && placements.includes(placement) &&
    (campaign.audience === "both" || campaign.audience === audience) &&
    (!campaign.specialty || campaign.specialty.toLowerCase() === specialty?.toLowerCase());
}
