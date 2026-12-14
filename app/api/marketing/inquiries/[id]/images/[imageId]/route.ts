import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import { resolveMarketingAdmin } from "@/lib/marketing/admin-auth";
import {
  deleteInspirationImage,
  getInspirationImage,
} from "@/lib/inspiration/media";
import { marketingRecordsAvailable } from "@/lib/marketing/inquiries";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: { id: string; imageId: string } },
) {
  if (!marketingRecordsAvailable())
    return new NextResponse(null, { status: 503 });
  const auth = await resolveAuthUser();
  if ("error" in auth) return new NextResponse(null, { status: auth.status });
  try {
    const admin = await resolveMarketingAdmin();
    const image = await prisma.marketingInquiryImage.findFirst({
      where: {
        id: params.imageId,
        inquiryId: params.id,
        ...(admin
          ? {}
          : {
              inquiry: {
                ownerId: auth.user.dbUserId,
                owner: { isActive: true },
              },
            }),
      },
      select: { imagePath: true },
    });
    if (!image) return new NextResponse(null, { status: 404 });
    const result = await getInspirationImage(image.imagePath);
    if (!result?.stream || result.blob.contentType !== "image/webp")
      return new NextResponse(null, { status: 404 });
    return new NextResponse(result.stream, {
      headers: {
        "Content-Type": "image/webp",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[MARKETING] Could not load private image", error);
    return new NextResponse(null, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: { id: string; imageId: string } },
) {
  if (!marketingRecordsAvailable())
    return NextResponse.json(
      { error: "Marketing images are not enabled." },
      { status: 503 },
    );
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin)
    return NextResponse.json(
      { error: "Invalid request origin." },
      { status: 403 },
    );
  const auth = await resolveAuthUser();
  if ("error" in auth)
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const image = await prisma.marketingInquiryImage.findFirst({
      where: {
        id: params.imageId,
        inquiryId: params.id,
        inquiry: { ownerId: auth.user.dbUserId, owner: { isActive: true } },
      },
      select: { id: true, imagePath: true },
    });
    if (!image)
      return NextResponse.json({ error: "Image not found." }, { status: 404 });
    await deleteInspirationImage(image.imagePath);
    await prisma.marketingInquiryImage.delete({ where: { id: image.id } });
    return NextResponse.json(
      { success: true },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("[MARKETING] Could not remove private image", error);
    return NextResponse.json(
      { error: "Unable to remove the image." },
      { status: 500 },
    );
  }
}
