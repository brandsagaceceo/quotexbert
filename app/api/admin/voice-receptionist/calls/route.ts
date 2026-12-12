import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { isSameOriginMutation, isVoiceAdminStorageAvailable } from "@/lib/voice-receptionist/admin-settings";
import { getVoiceCallBudget } from "@/lib/voice-receptionist/budget";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function retentionCutoff(now: Date) {
  const settings = await prisma.voiceReceptionistSettings.findUnique({
    where: { id: "default" }, select: { retentionDays: true, enabled: true },
  });
  if (!settings || settings.enabled || !Number.isInteger(settings.retentionDays) ||
      settings.retentionDays < 1 || settings.retentionDays > 365) {
    throw new Error("InvalidVoiceRetentionSettings");
  }
  return new Date(now.getTime() - settings.retentionDays * 86400000);
}

export async function GET() {
  if (!isVoiceAdminStorageAvailable()) return NextResponse.json({ error: "Not available" }, { status: 404 });
  if (!(await resolveSeoAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const now = new Date();
    const cutoff = await retentionCutoff(now);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const calls = await prisma.voiceReceptionistCall.findMany({
      where: { expiresAt: { gt: now }, startedAt: { gt: cutoff } },
      orderBy: { startedAt: "desc" },
      take: 50,
      select: {
        id: true, role: true, startedAt: true, endedAt: true, estimatedCostUsdMicros: true,
        summaryConsent: true, summary: true, callbackConsent: true, callbackNumber: true,
        callbackReason: true, humanFollowUpRequested: true, expiresAt: true,
      },
    });
    const totals = await prisma.voiceReceptionistCall.aggregate({
      where: {
        expiresAt: { gt: now },
        startedAt: { gte: monthStart, gt: cutoff },
      },
      _sum: { estimatedCostUsdMicros: true },
      _count: { _all: true, estimatedCostUsdMicros: true },
    });
    if (totals._sum.estimatedCostUsdMicros !== null &&
        !Number.isSafeInteger(totals._sum.estimatedCostUsdMicros)) throw new Error("VoiceCostOverflow");
    const budget = await getVoiceCallBudget();
    return NextResponse.json({ calls, totals, budget }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[VOICE_ADMIN] Call history unavailable", error instanceof Error ? error.name : "Error");
    return NextResponse.json({ error: "Call history is unavailable. Check database readiness." }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  if (!isVoiceAdminStorageAvailable()) return NextResponse.json({ error: "Not available" }, { status: 404 });
  if (!(await resolveSeoAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!isSameOriginMutation(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const raw = await request.text();
  if (raw.length > 200) return NextResponse.json({ error: "Request is too large" }, { status: 413 });
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return NextResponse.json({ error: "Invalid deletion request" }, { status: 400 });
  }
  const input = value as Record<string, unknown>;
  const purge = Object.keys(input).length === 1 && input.purgeExpired === true;
  const id = Object.keys(input).length === 1 && typeof input.id === "string" && /^[a-z0-9]{20,32}$/.test(input.id)
    ? input.id : null;
  if (!purge && !id) return NextResponse.json({ error: "Invalid deletion request" }, { status: 400 });
  try {
    const now = new Date();
    const where = id ? { id } : { OR: [{ expiresAt: { lte: now } }, { startedAt: { lte: await retentionCutoff(now) } }] };
    const result = await prisma.voiceReceptionistCall.deleteMany({ where });
    return NextResponse.json({ deleted: result.count });
  } catch (error) {
    console.error("[VOICE_ADMIN] Call deletion failed", error instanceof Error ? error.name : "Error");
    return NextResponse.json({ error: "Unable to delete call history. Check database readiness." }, { status: 503 });
  }
}
