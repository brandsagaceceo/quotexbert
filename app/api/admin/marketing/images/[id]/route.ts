import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveMarketingAdmin } from "@/lib/marketing/admin-auth";
import {
  MARKETING_BUSINESS_CATEGORIES,
  marketingRecordsAvailable,
} from "@/lib/marketing/inquiries";
import { readMarketingJson } from "@/lib/marketing/request";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } },
) {
  if (!marketingRecordsAvailable())
    return NextResponse.json(
      { error: "Marketing image review is not enabled." },
      { status: 503 },
    );
  const admin = await resolveMarketingAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await readMarketingJson(request);
  if (body.error) return body.error;
  const value = body.value;
  if (
    !value ||
    typeof value !== "object" ||
    !("decision" in value) ||
    !("note" in value) ||
    (value.decision !== "approved" && value.decision !== "rejected") ||
    typeof value.note !== "string" ||
    !value.note.trim() ||
    value.note.trim().length > 1800 ||
    (value.decision === "approved" &&
      (!("eligibilityVerified" in value) || value.eligibilityVerified !== true))
  ) {
    return NextResponse.json(
      { error: "A decision and review note are required." },
      { status: 400 },
    );
  }
  const decision = value.decision;
  const note = value.note.trim();
  try {
    await prisma.$transaction(async (tx) => {
      const image = await tx.marketingInquiryImage.findFirst({
        where: {
          id: params.id,
          reviewStatus: "pending",
          inquiry: {
            status: "reviewing",
            businessCategory: { in: [...MARKETING_BUSINESS_CATEGORIES] },
          },
        },
        select: { id: true, inquiryId: true },
      });
      if (!image) throw new ReviewConflictError();
      const changed = await tx.marketingInquiryImage.updateMany({
        where: {
          id: image.id,
          reviewStatus: "pending",
          inquiry: { status: "reviewing" },
        },
        data: {
          reviewStatus: decision,
          reviewedAt: new Date(),
          reviewedBy: admin.id,
        },
      });
      if (changed.count !== 1) throw new ReviewConflictError();
      await tx.marketingInquiryActivity.create({
        data: {
          inquiryId: image.inquiryId,
          adminId: admin.id,
          note: `Creative ${decision}: ${note}`,
        },
      });
    });
    return NextResponse.json(
      { success: true },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (error instanceof ReviewConflictError)
      return NextResponse.json(
        {
          error:
            "The image is already reviewed or its inquiry is not under review.",
        },
        { status: 409 },
      );
    console.error("[MARKETING] Could not review creative", error);
    return NextResponse.json(
      { error: "Unable to save creative review." },
      { status: 500 },
    );
  }
}

class ReviewConflictError extends Error {}
