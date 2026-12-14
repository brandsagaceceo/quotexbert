import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveMarketingAdmin } from "@/lib/marketing/admin-auth";
import { isCampaignContentApproved, marketingAdsEnabled, marketingCampaignRecordsAvailable } from "@/lib/marketing/campaigns";
import { campaignRelations } from "@/lib/marketing/campaign-query";
import { readMarketingJson } from "@/lib/marketing/request";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  if (!marketingCampaignRecordsAvailable()) return NextResponse.json({ error: "Campaign management is unavailable." }, { status: 503 });
  const admin = await resolveMarketingAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await readMarketingJson(request);
  if (body.error) return body.error;
  const value = body.value;
  if (!value || typeof value !== "object" || !("action" in value) ||
      !["approve", "reject", "activate", "pause"].some((item) => item === value.action) ||
      !("note" in value) || typeof value.note !== "string" || !value.note.trim() || value.note.trim().length > 1800) {
    return NextResponse.json({ error: "An action and review note are required." }, { status: 400 });
  }
  const action = value.action;
  const note = value.note.trim();
  if ((action === "approve" || action === "activate") && (!("confirmed" in value) || value.confirmed !== true)) {
    return NextResponse.json({ error: "Confirm the business, creative rights, guide and lead protections were reviewed." }, { status: 400 });
  }
  if (action === "activate" && !marketingAdsEnabled()) {
    return NextResponse.json({ error: "Advertising activation is not approved in this environment." }, { status: 403 });
  }
  try {
    await prisma.$transaction(async (tx) => {
      const campaign = await tx.marketingCampaign.findUnique({ where: { id: params.id }, include: campaignRelations });
      if (!campaign) throw new CampaignConflictError();
      const now = new Date();
      if ((action === "approve" || action === "activate") &&
          (!isCampaignContentApproved(campaign, now) || campaign.endsAt <= now)) throw new CampaignConflictError();
      let where: { id: string; status: string };
      let data: { status?: string; enabled: boolean; approvedAt?: Date | null; approvedBy?: string | null };
      if (action === "approve") {
        where = { id: campaign.id, status: "draft" };
        data = { status: "approved", enabled: false, approvedAt: now, approvedBy: admin.id };
      } else if (action === "reject") {
        where = { id: campaign.id, status: "draft" };
        data = { status: "rejected", enabled: false, approvedAt: null, approvedBy: null };
      } else {
        where = { id: campaign.id, status: "approved" };
        data = { enabled: action === "activate" };
      }
      const updated = await tx.marketingCampaign.updateMany({ where, data });
      if (updated.count !== 1) throw new CampaignConflictError();
      await tx.marketingInquiryActivity.create({
        data: { inquiryId: campaign.inquiryId, adminId: admin.id, note: `Campaign ${action}: ${note}` },
      });
    });
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof CampaignConflictError) return NextResponse.json({ error: "Campaign status, dates or approved content no longer allow this action." }, { status: 409 });
    console.error("[MARKETING] Unable to update campaign", error);
    return NextResponse.json({ error: "Unable to update campaign." }, { status: 500 });
  }
}

class CampaignConflictError extends Error {}
