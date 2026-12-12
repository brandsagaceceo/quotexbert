import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import { isSameOriginMutation, isVoiceAdminStorageAvailable, parseVoiceAdminSettings } from "@/lib/voice-receptionist/admin-settings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  if (!isVoiceAdminStorageAvailable()) return NextResponse.json({ error: "Not available" }, { status: 404 });
  if (!(await resolveSeoAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const settings = await prisma.voiceReceptionistSettings.findUnique({ where: { id: "default" } });
    return NextResponse.json({ settings }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[VOICE_ADMIN] Settings unavailable", error instanceof Error ? error.name : "Error");
    return NextResponse.json({ error: "Voice settings are unavailable. Check database readiness." }, { status: 503 });
  }
}

export async function PUT(request: Request) {
  if (!isVoiceAdminStorageAvailable()) return NextResponse.json({ error: "Not available" }, { status: 404 });
  if (!(await resolveSeoAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!isSameOriginMutation(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const raw = await request.text();
  if (raw.length > 6000) return NextResponse.json({ error: "Request is too large" }, { status: 413 });
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const input = parseVoiceAdminSettings(value);
  if (!input) return NextResponse.json({ error: "Enter valid settings. Enabling calls is not available." }, { status: 400 });
  try {
    const settings = await prisma.voiceReceptionistSettings.upsert({
      where: { id: "default" },
      create: { id: "default", ...input, enabled: false },
      update: { ...input, enabled: false },
    });
    return NextResponse.json({ settings });
  } catch (error) {
    console.error("[VOICE_ADMIN] Settings save failed", error instanceof Error ? error.name : "Error");
    return NextResponse.json({ error: "Unable to save voice settings. Check database readiness." }, { status: 503 });
  }
}
