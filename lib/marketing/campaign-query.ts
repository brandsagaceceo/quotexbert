import type { Prisma } from "@prisma/client";

export const campaignRelations = {
  inquiry: { select: { companyName: true, businessCategory: true, status: true } },
  image: { select: { inquiryId: true, reviewStatus: true } },
  article: { select: {
    id: true, slug: true, title: true, content: true, status: true, approvedAt: true, publishedAt: true,
    affiliateProducts: {
      where: { product: { active: true, editorialStatus: "approved", verificationStatus: "verified" } },
      orderBy: { product: { name: "asc" } },
      take: 10,
      select: { productId: true },
    },
  } },
  product: { select: {
    active: true, editorialStatus: true, verificationStatus: true, name: true, merchant: true,
    category: true, description: true, trackingUrl: true, destinationUrl: true,
    articles: { select: { articleId: true } },
  } },
} satisfies Prisma.MarketingCampaignInclude;
