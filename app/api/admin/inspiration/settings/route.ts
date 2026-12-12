import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import { isValidAmazonCanadaTag } from "@/lib/inspiration/amazon-associates";
import { isInspirationDraftSchedule } from "@/lib/inspiration/curated-drafts";
import { areAmazonSettingsReady } from "@/lib/seo/feature-flags";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await resolveSeoAdmin()))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!areAmazonSettingsReady())
    return NextResponse.json({ error: "Amazon settings are disabled until their database schema is ready." }, { status: 503 });
  try {
    const settings = await prisma.seoPublishingSettings.findUnique({
      where: { id: "default" },
      select: { amazonCanadaTag: true, inspirationDraftDays: true },
    });
    return NextResponse.json(
      { amazonCanadaTag: settings?.amazonCanadaTag ?? "", inspirationDraftDays: settings?.inspirationDraftDays ?? 7 },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("[AMAZON_SETTINGS] Failed to load", error instanceof Error ? error.name : "Error");
    return NextResponse.json(
      { error: "Amazon settings are unavailable. Verify database readiness." },
      { status: 503 },
    );
  }
}

export async function PUT(request: Request) {
  const admin = await resolveSeoAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canWriteInspirationContent())
    return NextResponse.json({ error: "Content settings require an enabled, isolated environment." }, { status: 403 });
  if (!areAmazonSettingsReady())
    return NextResponse.json({ error: "Amazon settings are disabled until their database schema is ready." }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 1000)
    return NextResponse.json({ error: "Request is too large." }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const value =
    body && typeof body === "object" && "amazonCanadaTag" in body
      ? body.amazonCanadaTag
      : null;
  const draftDays =
    body && typeof body === "object" && "inspirationDraftDays" in body
      ? body.inspirationDraftDays
      : null;
  if (
    typeof value !== "string" ||
    (value.trim() && !isValidAmazonCanadaTag(value.trim())) ||
    !isInspirationDraftSchedule(draftDays)
  )
    return NextResponse.json({ error: "Enter a valid Amazon Canada tracking ID and choose a draft schedule." }, { status: 400 });
  const amazonCanadaTag = value.trim() || null;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.seoPublishingSettings.upsert({
        where: { id: "default" },
        create: { id: "default", amazonCanadaTag, inspirationDraftDays: draftDays },
        update: { amazonCanadaTag, inspirationDraftDays: draftDays },
      });
      await tx.seoPublishingEvent.create({
        data: {
          actorId: admin.id,
          action: "amazon_tracking_id_updated",
          detail: `${amazonCanadaTag ? "Amazon Canada tracking ID configured" : "Amazon Canada tracking ID removed"}; curated drafts: ${draftDays} days per week.`,
        },
      });
    });
    return NextResponse.json({ amazonCanadaTag: amazonCanadaTag ?? "", inspirationDraftDays: draftDays });
  } catch (error) {
    console.error("[AMAZON_SETTINGS] Failed to save", error instanceof Error ? error.name : "Error");
    return NextResponse.json(
      { error: "Unable to save Amazon settings. Verify database readiness." },
      { status: 503 },
    );
  }
}
