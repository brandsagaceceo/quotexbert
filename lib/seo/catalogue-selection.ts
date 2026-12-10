import { prisma } from "@/lib/prisma";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import { getRecommendationCategory } from "@/lib/inspiration/recommendation-category";
import {
  isApprovedAmazonCaUrl,
  isApprovedAmazonTrackingUrl,
  isSafeInspirationText,
} from "@/lib/inspiration/safety";
import type { SeoTopic } from "@/lib/seo/topics";

export async function selectSeoCatalogueProductIds(topic: SeoTopic): Promise<string[]> {
  if (!canWriteInspirationContent()) return [];
  const category =
    getRecommendationCategory(topic.category) ||
    getRecommendationCategory(topic.query) ||
    getRecommendationCategory(topic.titleBrief);
  if (!category) return [];
  const products = await prisma.affiliateProduct.findMany({
    where: {
      category,
      active: true,
      editorialStatus: "approved",
      verificationStatus: "verified",
    },
    select: { id: true, name: true, destinationUrl: true, trackingUrl: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 30,
  });
  return products
    .filter((product) =>
      isSafeInspirationText(product.name) &&
      isApprovedAmazonCaUrl(product.destinationUrl) &&
      isApprovedAmazonTrackingUrl(product.trackingUrl),
    )
    .slice(0, 3)
    .map((product) => product.id);
}
