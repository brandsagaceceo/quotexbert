import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getInspirationImage } from "@/lib/inspiration/media";
import { isCampaignContentApproved, marketingAdsEnabled } from "@/lib/marketing/campaigns";
import { campaignRelations } from "@/lib/marketing/campaign-query";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  if (!marketingAdsEnabled()) return new NextResponse(null, { status: 404 });
  try {
    const [settings, campaign] = await Promise.all([
      prisma.marketingAdSettings.findUnique({ where: { id: "default" } }),
      prisma.marketingCampaign.findUnique({ where: { id: params.id }, include: {
        ...campaignRelations,
        image: { select: { inquiryId: true, reviewStatus: true, imagePath: true } },
      } }),
    ]);
    const now = new Date();
    if (!settings?.enabled || !campaign || campaign.status !== "approved" || !campaign.enabled ||
        !campaign.approvedAt || !campaign.approvedBy || campaign.startsAt > now || campaign.endsAt <= now ||
        !campaign.image || !isCampaignContentApproved(campaign, now)) return new NextResponse(null, { status: 404 });
    const result = await getInspirationImage(campaign.image.imagePath);
    if (!result?.stream || result.blob.contentType !== "image/webp") return new NextResponse(null, { status: 404 });
    return new NextResponse(result.stream, { headers: { "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[MARKETING] Unable to load promotion image", error);
    return new NextResponse(null, { status: 500 });
  }
}
