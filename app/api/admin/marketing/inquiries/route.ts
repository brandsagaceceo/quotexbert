import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveMarketingAdmin } from "@/lib/marketing/admin-auth";
import {
  marketingRecordsAvailable,
  parseMarketingReview,
} from "@/lib/marketing/inquiries";
import { readMarketingJson } from "@/lib/marketing/request";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store" };

export async function GET() {
  if (!marketingRecordsAvailable())
    return NextResponse.json(
      { error: "Marketing inquiries are not enabled." },
      { status: 503 },
    );
  if (!(await resolveMarketingAdmin()))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const inquiries = await prisma.marketingInquiry.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        activities: { orderBy: { createdAt: "desc" }, take: 50 },
        images: {
          select: {
            id: true,
            kind: true,
            reviewStatus: true,
            permissionConfirmedAt: true,
            reviewedAt: true,
            createdAt: true,
          },
        },
      },
    });
    return NextResponse.json({ inquiries }, { headers: noStore });
  } catch (error) {
    console.error("[MARKETING] Could not load administration", error);
    return NextResponse.json(
      { error: "Unable to load inquiries." },
      { status: 500, headers: noStore },
    );
  }
}

export async function PATCH(request: Request) {
  if (!marketingRecordsAvailable())
    return NextResponse.json(
      { error: "Marketing inquiries are not enabled." },
      { status: 503 },
    );
  const admin = await resolveMarketingAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await readMarketingJson(request);
  if (body.error) return body.error;
  const input = body.value;
  if (
    !input ||
    typeof input !== "object" ||
    !("id" in input) ||
    typeof input.id !== "string" ||
    input.id.length > 100
  ) {
    return NextResponse.json(
      { error: "An inquiry is required." },
      { status: 400 },
    );
  }
  const review = parseMarketingReview(input);
  if (!review)
    return NextResponse.json(
      { error: "Invalid review details." },
      { status: 400 },
    );
  const inquiryId = input.id;
  try {
    const inquiry = await prisma.$transaction(async (tx) => {
      const updated = await tx.marketingInquiry.update({
        where: { id: inquiryId },
        data: {
          status: review.status,
          followUpAt: review.followUpAt,
          proposedPackage: review.proposedPackage,
        },
        select: { id: true },
      });
      await tx.marketingInquiryActivity.create({
        data: { inquiryId: updated.id, adminId: admin.id, note: review.note },
      });
      return updated;
    });
    return NextResponse.json({ inquiry }, { headers: noStore });
  } catch (error) {
    console.error("[MARKETING] Could not save review", error);
    return NextResponse.json(
      { error: "Unable to save the review." },
      { status: 500, headers: noStore },
    );
  }
}
