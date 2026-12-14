import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import { marketingImageUploadsEnabled } from "@/lib/marketing/inquiries";
import { readMarketingForm } from "@/lib/marketing/request";
import {
  deleteInspirationImage,
  uploadInspirationImage,
} from "@/lib/inspiration/media";
import {
  getInspirationImageValidationIssue,
  INSPIRATION_IMAGE_VALIDATION_MESSAGES,
} from "@/lib/inspiration/image-validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  if (!marketingImageUploadsEnabled())
    return NextResponse.json(
      { error: "Marketing image uploads are not enabled." },
      { status: 503 },
    );
  const auth = await resolveAuthUser();
  if ("error" in auth)
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  const ownerId = auth.user.dbUserId;
  let inquiry;
  try {
    inquiry = await prisma.marketingInquiry.findFirst({
      where: {
        id: params.id,
        ownerId,
        status: { in: ["submitted", "reviewing", "contacted"] },
        owner: { isActive: true },
      },
      select: { id: true },
    });
  } catch (error) {
    console.error("[MARKETING] Could not verify image ownership", error);
    return NextResponse.json(
      { error: "Unable to verify this inquiry." },
      { status: 500 },
    );
  }
  if (!inquiry)
    return NextResponse.json(
      { error: "Inquiry not found or no longer accepting images." },
      { status: 404 },
    );
  const parsed = await readMarketingForm(request);
  if (parsed.error) return parsed.error;
  const file = parsed.value.get("file");
  const kind = parsed.value.get("kind");
  if (
    !(file instanceof File) ||
    (kind !== "logo" && kind !== "creative") ||
    parsed.value.get("rightsConfirmed") !== "true"
  ) {
    return NextResponse.json(
      {
        error:
          "Choose an image and confirm permission for QuoteXbert to review and display it.",
      },
      { status: 400 },
    );
  }
  const issue = getInspirationImageValidationIssue(file);
  if (issue)
    return NextResponse.json(
      { error: INSPIRATION_IMAGE_VALIDATION_MESSAGES[issue] },
      { status: issue === "too_large" ? 413 : 400 },
    );
  let uploadedPath: string | null = null;
  try {
    uploadedPath = await uploadInspirationImage(
      Buffer.from(await file.arrayBuffer()),
      ownerId,
    );
    const imagePath = uploadedPath;
    const image = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${inquiry.id}))`;
      const current = await tx.marketingInquiry.findFirst({
        where: {
          id: inquiry.id,
          ownerId,
          status: { in: ["submitted", "reviewing", "contacted"] },
          owner: { isActive: true },
        },
        select: { id: true },
      });
      if (!current) throw new InquiryClosedError();
      const count = await tx.marketingInquiryImage.count({
        where: { inquiryId: inquiry.id },
      });
      if (count >= 6) throw new ImageLimitError();
      return tx.marketingInquiryImage.create({
        data: { inquiryId: inquiry.id, imagePath, kind },
        select: { id: true, kind: true, reviewStatus: true, createdAt: true },
      });
    });
    uploadedPath = null;
    return NextResponse.json(
      { image },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (uploadedPath) {
      try {
        await deleteInspirationImage(uploadedPath);
      } catch (cleanupError) {
        console.error(
          "[MARKETING] Failed to remove unlinked image",
          cleanupError,
        );
      }
    }
    if (error instanceof ImageLimitError)
      return NextResponse.json(
        { error: "An inquiry can contain at most six images." },
        { status: 429 },
      );
    if (error instanceof InquiryClosedError)
      return NextResponse.json(
        { error: "This inquiry no longer accepts images." },
        { status: 409 },
      );
    console.error("[MARKETING] Could not save image", error);
    return NextResponse.json(
      { error: "Unable to save the image." },
      { status: 500 },
    );
  }
}

class ImageLimitError extends Error {}
class InquiryClosedError extends Error {}
