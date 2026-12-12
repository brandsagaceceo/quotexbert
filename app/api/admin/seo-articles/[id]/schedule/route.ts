import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { isSeoPublishingSchemaReady } from "@/lib/seo/feature-flags";

export const dynamic = "force-dynamic";

export async function PUT(
  request: Request,
  { params }: { params: { id: string } },
) {
  const admin = await resolveSeoAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!isSeoPublishingSchemaReady())
    return NextResponse.json({ error: "SEO scheduling is disabled until its database schema is ready." }, { status: 503 });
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
  const value =
    body && typeof body === "object" && "scheduledFor" in body
      ? body.scheduledFor
      : undefined;
  if (value !== null && typeof value !== "string") {
    return NextResponse.json(
      { error: "Provide a publication time or cancel the schedule." },
      { status: 400 },
    );
  }
  const scheduledFor = value === null ? null : new Date(value);
  const now = Date.now();
  if (
    scheduledFor &&
    (!Number.isFinite(scheduledFor.getTime()) ||
      scheduledFor.getTime() < now + 5 * 60_000 ||
      scheduledFor.getTime() > now + 90 * 86_400_000)
  ) {
    return NextResponse.json(
      {
        error:
          "Choose a time at least five minutes and at most 90 days from now.",
      },
      { status: 400 },
    );
  }
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.seoArticle.findUnique({
        where: { id: params.id },
        select: { status: true, approvedAt: true },
      });
      if (!current || current.status !== "approved" || !current.approvedAt)
        return false;
      const article = await tx.seoArticle.updateMany({
        where: {
          id: params.id,
          status: "approved",
          approvedAt: current.approvedAt,
        },
        data: { scheduledFor },
      });
      if (article.count !== 1) return false;
      await tx.seoPublishingEvent.create({
        data: {
          articleId: params.id,
          actorId: admin.id,
          action: scheduledFor ? "auto_schedule" : "auto_schedule_cancelled",
          detail: scheduledFor
            ? JSON.stringify({
                approvedAt: current.approvedAt.toISOString(),
                scheduledFor: scheduledFor.toISOString(),
              })
            : null,
        },
      });
      return true;
    });
    if (!updated)
      return NextResponse.json(
        { error: "Only an approved article can be scheduled." },
        { status: 409 },
      );
    return NextResponse.json({ success: true, scheduledFor });
  } catch (error) {
    console.error(
      "[SEO_SCHEDULE] Unable to update article schedule",
      error instanceof Error ? error.name : "Error",
    );
    return NextResponse.json(
      { error: "Unable to update article schedule." },
      { status: 500 },
    );
  }
}
