import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import { marketingCampaignRecordsAvailable } from "@/lib/marketing/campaigns";
import { getCampaignMetrics } from "@/lib/marketing/metrics";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store" };

export async function GET() {
  if (!marketingCampaignRecordsAvailable()) return NextResponse.json({ error: "Campaign reporting is unavailable." }, { status: 503 });
  const auth = await resolveAuthUser();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const campaigns = await prisma.marketingCampaign.findMany({
      where: { inquiry: { ownerId: auth.user.dbUserId, owner: { isActive: true } } },
      select: { id: true, title: true, status: true, enabled: true, startsAt: true, endsAt: true },
      orderBy: { createdAt: "desc" }, take: 100,
    });
    const metrics = await getCampaignMetrics(campaigns.map((item) => item.id));
    return NextResponse.json({ campaigns, metrics }, { headers: noStore });
  } catch (error) {
    console.error("[MARKETING] Unable to load advertiser campaigns", error);
    return NextResponse.json({ error: "Unable to load campaigns." }, { status: 500, headers: noStore });
  }
}
