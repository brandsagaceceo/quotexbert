import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveMarketingAdmin } from "@/lib/marketing/admin-auth";
import { marketingAdsEnabled, marketingCampaignRecordsAvailable, parseCampaignDraft } from "@/lib/marketing/campaigns";
import { campaignRelations } from "@/lib/marketing/campaign-query";
import { readMarketingJson } from "@/lib/marketing/request";
import { getCampaignMetrics } from "@/lib/marketing/metrics";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store" };

export async function GET() {
  if (!marketingCampaignRecordsAvailable()) return NextResponse.json({ error: "Campaign management is unavailable." }, { status: 503 });
  if (!(await resolveMarketingAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const [campaigns, settings, inquiries, articles, products] = await Promise.all([
      prisma.marketingCampaign.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: campaignRelations }),
      prisma.marketingAdSettings.findUnique({ where: { id: "default" } }),
      prisma.marketingInquiry.findMany({
        where: { status: { in: ["reviewing", "contacted"] } },
        select: { id: true, companyName: true, images: { where: { reviewStatus: "approved" }, select: { id: true, kind: true } } },
        orderBy: { createdAt: "desc" }, take: 100,
      }),
      prisma.seoArticle.findMany({ where: { status: "published", approvedAt: { not: null }, publishedAt: { not: null } }, select: { id: true, title: true, slug: true }, take: 100, orderBy: { publishedAt: "desc" } }),
      prisma.affiliateProduct.findMany({ where: { active: true, editorialStatus: "approved", verificationStatus: "verified" }, select: { id: true, name: true }, take: 100, orderBy: { name: "asc" } }),
    ]);
    const campaignSummaries = campaigns.map(({ article, ...campaign }) => {
      const { content: _content, ...articleSummary } = article;
      return { ...campaign, article: articleSummary };
    });
    const metrics = await getCampaignMetrics(campaigns.map((campaign) => campaign.id));
    return NextResponse.json({ campaigns: campaignSummaries, metrics, settings: settings ?? { enabled: false, frequency: 7 }, inquiries, articles, products, adsEnabled: marketingAdsEnabled() }, { headers: noStore });
  } catch (error) {
    console.error("[MARKETING] Unable to load campaigns", error);
    return NextResponse.json({ error: "Unable to load campaigns." }, { status: 500, headers: noStore });
  }
}

export async function POST(request: Request) {
  if (!marketingCampaignRecordsAvailable()) return NextResponse.json({ error: "Campaign management is unavailable." }, { status: 503 });
  const admin = await resolveMarketingAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await readMarketingJson(request);
  if (body.error) return body.error;
  const data = parseCampaignDraft(body.value);
  if (!data) return NextResponse.json({ error: "Invalid campaign details. Contact information and off-platform links are not allowed in creative text." }, { status: 400 });
  try {
    const image = await prisma.marketingInquiryImage.findFirst({
      where: { id: data.imageId, inquiryId: data.inquiryId, reviewStatus: "approved", inquiry: { status: { in: ["reviewing", "contacted"] } } },
      select: { id: true },
    });
    const article = await prisma.seoArticle.findFirst({
      where: { id: data.articleId, status: "published", approvedAt: { not: null }, publishedAt: { lte: new Date() } },
      select: { id: true },
    });
    if (!image || !article) return NextResponse.json({ error: "Choose an approved inquiry image and a published approved guide." }, { status: 400 });
    if (data.productId) {
      const product = await prisma.affiliateProductArticle.findFirst({
        where: { productId: data.productId, articleId: data.articleId, product: { active: true, editorialStatus: "approved", verificationStatus: "verified" } },
        select: { productId: true },
      });
      if (!product) return NextResponse.json({ error: "The product must be approved and linked to this guide." }, { status: 400 });
    }
    const campaign = await prisma.marketingCampaign.create({ data, select: { id: true, status: true } });
    return NextResponse.json({ campaign }, { status: 201, headers: noStore });
  } catch (error) {
    console.error("[MARKETING] Unable to create campaign", error);
    return NextResponse.json({ error: "Unable to create campaign." }, { status: 500, headers: noStore });
  }
}

export async function PATCH(request: Request) {
  if (!marketingCampaignRecordsAvailable()) return NextResponse.json({ error: "Campaign management is unavailable." }, { status: 503 });
  if (!(await resolveMarketingAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await readMarketingJson(request);
  if (body.error) return body.error;
  const value = body.value;
  if (!value || typeof value !== "object" || !("enabled" in value) || typeof value.enabled !== "boolean" ||
      !("frequency" in value) || typeof value.frequency !== "number" || !Number.isInteger(value.frequency) ||
      value.frequency < 6 || value.frequency > 8) return NextResponse.json({ error: "Choose a frequency between six and eight." }, { status: 400 });
  if (value.enabled && (!marketingAdsEnabled() || !("confirmed" in value) || value.confirmed !== true)) {
    return NextResponse.json({ error: "Advertising activation is not approved in this environment." }, { status: 403 });
  }
  try {
    const settings = await prisma.marketingAdSettings.upsert({
      where: { id: "default" },
      create: { enabled: value.enabled, frequency: value.frequency },
      update: { enabled: value.enabled, frequency: value.frequency },
    });
    return NextResponse.json({ settings }, { headers: noStore });
  } catch (error) {
    console.error("[MARKETING] Unable to save ad settings", error);
    return NextResponse.json({ error: "Unable to save settings." }, { status: 500 });
  }
}
