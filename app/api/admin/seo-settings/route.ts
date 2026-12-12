import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { isSeoWeeklySchedule } from "@/lib/seo/publication-schedule";
import { isSeoPublishingSchemaReady } from "@/lib/seo/feature-flags";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await resolveSeoAdmin()))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!isSeoPublishingSchemaReady())
    return NextResponse.json({ error: "SEO settings are disabled until their database schema is ready." }, { status: 503 });
  try {
    const settings = await prisma.seoPublishingSettings.findUnique({
      where: { id: "default" },
      select: { weeklyLimit: true, autoPublish: true, paused: true },
    });
    const weeklyLimit = settings?.weeklyLimit ?? 3;
    if (!isSeoWeeklySchedule(weeklyLimit)) throw new Error("Invalid schedule");
    return NextResponse.json({
      weeklyLimit,
      autoPublish: settings?.autoPublish ?? false,
      paused: settings?.paused ?? false,
    });
  } catch (error) {
    console.error(
      "[SEO_SETTINGS] Unable to load schedule",
      error instanceof Error ? error.name : "Error",
    );
    return NextResponse.json(
      {
        error:
          "SEO schedule settings are unavailable. Verify database readiness.",
      },
      { status: 503 },
    );
  }
}

export async function PUT(request: Request) {
  const admin = await resolveSeoAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!isSeoPublishingSchemaReady())
    return NextResponse.json({ error: "SEO settings are disabled until their database schema is ready." }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 1000)
    return NextResponse.json(
      { error: "Request is too large" },
      { status: 413 },
    );
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const weeklyLimit =
    body && typeof body === "object" && "weeklyLimit" in body
      ? body.weeklyLimit
      : null;
  const autoPublish =
    body && typeof body === "object" && "autoPublish" in body
      ? body.autoPublish
      : null;
  const paused =
    body && typeof body === "object" && "paused" in body ? body.paused : null;
  if (
    !isSeoWeeklySchedule(weeklyLimit) ||
    typeof autoPublish !== "boolean" ||
    typeof paused !== "boolean"
  ) {
    return NextResponse.json(
      {
        error:
          "Choose 3, 4 or 5 articles per week and a publishing preference.",
      },
      { status: 400 },
    );
  }
  try {
    await prisma.$transaction(async (tx) => {
      await tx.seoPublishingSettings.upsert({
        where: { id: "default" },
        create: { id: "default", weeklyLimit, autoPublish, paused },
        update: { weeklyLimit, autoPublish, paused },
        select: { id: true },
      });
      await tx.seoPublishingEvent.create({
        data: {
          actorId: admin.id,
          action: "schedule_updated",
          detail: `Weekly schedule: ${weeklyLimit}; automatic publishing: ${autoPublish ? "on" : "off"}; paused: ${paused ? "yes" : "no"}`,
        },
      });
    });
    return NextResponse.json({ weeklyLimit, autoPublish, paused });
  } catch (error) {
    console.error(
      "[SEO_SETTINGS] Unable to save schedule",
      error instanceof Error ? error.name : "Error",
    );
    return NextResponse.json(
      { error: "Unable to save SEO schedule. Verify database readiness." },
      { status: 503 },
    );
  }
}
