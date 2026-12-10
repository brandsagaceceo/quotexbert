import { NextResponse } from "next/server";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import { prisma } from "@/lib/prisma";
import {
  isAmazonCreatorsLookupEnabled,
  lookupAmazonCanadaItem,
} from "@/lib/inspiration/amazon-creators-api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await resolveSeoAdmin()))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canWriteInspirationContent() || !isAmazonCreatorsLookupEnabled())
    return NextResponse.json(
      { error: "Amazon Creators API lookup is disabled pending approval and usage controls." },
      { status: 503 },
    );
  const raw = await request.text();
  if (raw.length > 500)
    return NextResponse.json({ error: "Request is too large." }, { status: 413 });
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (
    !value ||
    typeof value !== "object" ||
    !("asin" in value) ||
    typeof value.asin !== "string" ||
    !/^[A-Z0-9]{10}$/.test(value.asin) ||
    !("confirmed" in value) ||
    value.confirmed !== true
  )
    return NextResponse.json({ error: "Confirm an exact product ASIN." }, { status: 400 });
  try {
    const settings = await prisma.seoPublishingSettings.findUnique({
      where: { id: "default" },
      select: { amazonCanadaTag: true },
    });
    const clientId = process.env.AMAZON_CREATORS_CLIENT_ID;
    const clientSecret = process.env.AMAZON_CREATORS_CLIENT_SECRET;
    if (!settings?.amazonCanadaTag || !clientId || !clientSecret)
      return NextResponse.json({ error: "Amazon lookup configuration is incomplete." }, { status: 503 });
    const item = await lookupAmazonCanadaItem(value.asin, settings.amazonCanadaTag, {
      clientId,
      clientSecret,
    });
    return NextResponse.json(
      { item, message: "Review product identity, destination and rights before adding an inactive catalogue candidate." },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    const errorType =
      error instanceof Error && /^AMAZON_[A-Z_]+$/.test(error.message)
        ? error.message
        : "Error";
    console.error("[AMAZON_CREATORS] Lookup failed", errorType);
    return NextResponse.json({ error: "Amazon product lookup is unavailable." }, { status: 502 });
  }
}
