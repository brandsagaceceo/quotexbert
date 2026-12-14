import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MARKETING_PLACEMENTS } from "@/lib/marketing/inquiries";
import { isEligibleCampaign, marketingAdsEnabled } from "@/lib/marketing/campaigns";
import { campaignRelations } from "@/lib/marketing/campaign-query";
import { AFFILIATE_DISCLOSURE } from "@/lib/seo/affiliate-products";
import { resolveMarketingAudience } from "@/lib/marketing/audience";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  if (!marketingAdsEnabled()) return NextResponse.json({ ad: null }, { headers: noStore });
  const placement = MARKETING_PLACEMENTS.find((item) => item === request.nextUrl.searchParams.get("placement"));
  const specialty = request.nextUrl.searchParams.get("specialty");
  const excludeSlug = request.nextUrl.searchParams.get("excludeSlug");
  if (!placement ||
      (specialty && specialty.length > 80) ||
      (excludeSlug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(excludeSlug))) return NextResponse.json({ error: "Invalid placement." }, { status: 400 });
  try {
    const audience = await resolveMarketingAudience();
    if (placement === "job_board" && audience !== "contractors") return NextResponse.json({ ad: null }, { headers: noStore });
    const settings = await prisma.marketingAdSettings.findUnique({ where: { id: "default" } });
    if (!settings?.enabled || settings.frequency < 6 || settings.frequency > 8) return NextResponse.json({ ad: null }, { headers: noStore });
    const now = new Date();
    const candidates = await prisma.marketingCampaign.findMany({
      where: { status: "approved", enabled: true, startsAt: { lte: now }, endsAt: { gt: now } },
      include: campaignRelations, orderBy: { createdAt: "asc" }, take: 100,
    });
    const campaign = candidates.find((candidate) => candidate.article.slug !== excludeSlug && isEligibleCampaign(candidate, placement, audience, specialty, now));
    if (!campaign) return NextResponse.json({ ad: null }, { headers: noStore });
    return NextResponse.json({
      ad: {
        id: campaign.id,
        title: campaign.title,
        description: campaign.description,
        imageUrl: `/api/marketing/campaigns/${encodeURIComponent(campaign.id)}/image`,
        href: `/blog/${encodeURIComponent(campaign.article.slug)}`,
        label: campaign.kind === "affiliate" ? "Affiliate promotion" : "Sponsored",
        disclosure: campaign.kind === "affiliate" ? AFFILIATE_DISCLOSURE : "Sponsored content",
      },
      frequency: settings.frequency,
    }, { headers: noStore });
  } catch (error) {
    console.error("[MARKETING] Unable to load placement", error);
    return NextResponse.json({ error: "Unable to load promotion." }, { status: 500, headers: noStore });
  }
}
