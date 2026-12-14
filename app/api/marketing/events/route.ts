import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MARKETING_PLACEMENTS } from "@/lib/marketing/inquiries";
import { isEligibleCampaign, marketingAdsEnabled } from "@/lib/marketing/campaigns";
import { campaignRelations } from "@/lib/marketing/campaign-query";
import { readMarketingJson } from "@/lib/marketing/request";
import { resolveMarketingAudience } from "@/lib/marketing/audience";

export const dynamic = "force-dynamic";
const EVENTS = ["impression", "click", "article_visit", "outbound_click"] as const;

export async function POST(request: Request) {
  if (!marketingAdsEnabled()) return NextResponse.json({ error: "Advertising measurement is disabled." }, { status: 503 });
  const body = await readMarketingJson(request);
  if (body.error) return body.error;
  const value = body.value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return NextResponse.json({ error: "Invalid measurement." }, { status: 400 });
  const data = value as Record<string, unknown>;
  const placement = MARKETING_PLACEMENTS.find((item) => item === data.placement);
  const event = EVENTS.find((item) => item === data.event);
  if (!placement || !event ||
      typeof data.campaignId !== "string" || !data.campaignId || data.campaignId.length > 100 ||
      typeof data.eventId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(data.eventId) ||
      !(data.specialty === null || (typeof data.specialty === "string" && data.specialty.length <= 80))) {
    return NextResponse.json({ error: "Invalid measurement." }, { status: 400 });
  }
  const eventId = data.eventId;
  try {
    const audience = await resolveMarketingAudience();
    if (placement === "job_board" && audience !== "contractors") return NextResponse.json({ error: "Promotion is unavailable." }, { status: 404 });
    const [settings, campaign] = await Promise.all([
      prisma.marketingAdSettings.findUnique({ where: { id: "default" } }),
      prisma.marketingCampaign.findUnique({ where: { id: data.campaignId }, include: campaignRelations }),
    ]);
    if (!settings?.enabled || !campaign || !isEligibleCampaign(campaign, placement, audience, data.specialty, new Date()) ||
        ((event === "article_visit" || event === "outbound_click") && data.articleSlug !== campaign.article.slug) ||
        (event === "outbound_click" && (campaign.kind !== "affiliate" || data.productId !== campaign.productId))) {
      return NextResponse.json({ error: "Promotion is unavailable." }, { status: 404 });
    }
    await prisma.$transaction(async (tx) => {
      await tx.marketingAdEventReceipt.create({ data: { id: eventId } });
      await tx.analytics.create({ data: {
        eventName: `marketing_ad_${event}`,
        eventData: { campaignId: campaign.id, placement, eventId },
      } });
    });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return new NextResponse(null, { status: 204 });
    console.error("[MARKETING] Unable to record measurement", error);
    return NextResponse.json({ error: "Unable to record measurement." }, { status: 500 });
  }
}
