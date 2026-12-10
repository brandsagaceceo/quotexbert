import { NextRequest, NextResponse } from "next/server";
import { getVisibleLeads } from "@/lib/subscription-access";
import {
  getPrivateImage,
  isPrivatePhotoPathname,
  privatePhotoUrl,
} from "@/lib/upload";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import { privatePhotoAccessAllowed } from "@/lib/private-photo-records";
import {
  marketplaceTestLeadWhereForContractor,
} from "@/lib/marketplace-test-isolation";
import { optimizeDisplayPhoto } from "@/lib/image-optimization";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json(
        { error: authResult.error },
        { status: authResult.status },
      );
    }

    const pathname = request.nextUrl.searchParams.get("pathname");
    if (!pathname) {
      return NextResponse.json({ error: "Photo path required" }, { status: 400 });
    }
    if (!isPrivatePhotoPathname(pathname)) {
      return NextResponse.json({ error: "Invalid photo path" }, { status: 400 });
    }

    const photoUrl = privatePhotoUrl(pathname);
    const ownerId = pathname.split("/")[1];
    if (!ownerId) {
      return NextResponse.json({ error: "Invalid photo path" }, { status: 400 });
    }
    const isOwner = ownerId === authResult.user.dbUserId;
    let hasPublishedLeadAccess = false;
    let isActiveContractor = false;

    if (!isOwner) {
      const testLeadWhere = marketplaceTestLeadWhereForContractor(
        authResult.user.dbUserId,
      );
      const [actor, lead] = await Promise.all([
        prisma.user.findUnique({
          where: { id: authResult.user.dbUserId },
          select: { role: true, isActive: true },
        }),
        prisma.lead.findFirst({
          where: {
            homeownerId: ownerId,
            published: true,
            photos: { contains: photoUrl },
            ...(testLeadWhere
              ? { OR: [{ isSeeded: false }, testLeadWhere] }
              : { isSeeded: false }),
          },
          select: { id: true },
        }),
      ]);
      isActiveContractor =
        actor?.role === "contractor" && actor.isActive;

      if (isActiveContractor && lead) {
        const visibleLeads = await getVisibleLeads(authResult.user.dbUserId);
        hasPublishedLeadAccess = visibleLeads.some(
          (visibleLead) => visibleLead.id === lead.id && visibleLead.hasAccess,
        );
      }
    }

    if (
      !privatePhotoAccessAllowed(
        isOwner,
        isActiveContractor,
        hasPublishedLeadAccess,
      )
    ) {
      return NextResponse.json({ error: "Photo not found" }, { status: 404 });
    }

    const result = await getPrivateImage(pathname);
    if (!result) {
      return NextResponse.json({ error: "Photo not found" }, { status: 404 });
    }
    const contentType = result.blob.contentType;
    if (typeof contentType !== "string" || !contentType.startsWith("image/")) {
      return NextResponse.json({ error: "Unsupported photo type" }, { status: 415 });
    }

    const variant = request.nextUrl.searchParams.get("variant");
    if (variant === "thumbnail" || variant === "medium") {
      if (!result.stream) {
        return NextResponse.json({ error: "Photo not found" }, { status: 404 });
      }
      const reader = result.stream.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 5 * 1024 * 1024) throw new Error("IMAGE_SIZE_INVALID");
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const thumbnail = await optimizeDisplayPhoto(Buffer.concat(chunks), {
        maxBytes: 5 * 1024 * 1024,
        width: variant === "thumbnail" ? 480 : 960,
        height: variant === "thumbnail" ? 480 : 960,
        declaredType: contentType,
      });
      return new NextResponse(new Uint8Array(thumbnail), {
        headers: {
          "Content-Type": "image/webp",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
        },
      });
    }

    return new NextResponse(result.stream, {
      headers: {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[PrivatePhoto GET] Error:", error);
    return NextResponse.json(
      { error: "Failed to fetch photo" },
      { status: 500 },
    );
  }
}
