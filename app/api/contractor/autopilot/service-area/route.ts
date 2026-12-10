import { NextResponse } from "next/server";
import { areAutoPilotServiceAreasEnabled, parseAutoPilotServiceCities } from "@/lib/contractor-autopilot/service-area";
import { readCrmBody } from "@/lib/contractor-crm/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function actor() {
  const auth = await resolveAuthUser();
  if ("error" in auth) return { response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  const user = await prisma.user.findUnique({ where: { id: auth.user.dbUserId }, select: { id: true, role: true, isActive: true } });
  if (!user || user.role !== "contractor" || !user.isActive) return { response: NextResponse.json({ error: "An active contractor account is required." }, { status: 403 }) };
  return { contractorId: user.id };
}
const unavailable = () => NextResponse.json({ error: "AutoPilot service areas are unavailable." }, { status: 503 });

export async function GET() {
  if (!areAutoPilotServiceAreasEnabled()) return unavailable();
  try {
    const user = await actor();
    if ("response" in user) return user.response;
    const area = await prisma.contractorAutoPilotServiceArea.findUnique({ where: { contractorId: user.contractorId }, select: { cities: true } });
    const cities = area ? parseAutoPilotServiceCities(area.cities) : [];
    if (!cities) throw new Error("INVALID_STORED_SERVICE_AREA");
    return NextResponse.json({ cities }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[AUTOPILOT SERVICE AREA] Failed to load", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load service cities." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  if (!areAutoPilotServiceAreasEnabled()) return unavailable();
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return NextResponse.json({ error: "Invalid request." }, { status: 415 });
  try {
    const user = await actor();
    if ("response" in user) return user.response;
    let input: unknown;
    try { input = await readCrmBody(request); } catch { return NextResponse.json({ error: "Invalid service cities." }, { status: 400 }); }
    if (!input || typeof input !== "object" || Array.isArray(input)) return NextResponse.json({ error: "Invalid service cities." }, { status: 400 });
    const cities = parseAutoPilotServiceCities((input as Record<string, unknown>).cities);
    if (!cities) return NextResponse.json({ error: "Enter 1 to 30 unique cities, each up to 100 characters." }, { status: 400 });
    await prisma.contractorAutoPilotServiceArea.upsert({
      where: { contractorId: user.contractorId },
      create: { contractorId: user.contractorId, cities },
      update: { cities, revision: { increment: 1 } },
    });
    return NextResponse.json({ cities });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2034" || error.code === "P2002")) {
      return NextResponse.json({ error: "Service cities changed. Reload and try again." }, { status: 409 });
    }
    console.error("[AUTOPILOT SERVICE AREA] Failed to save", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to save service cities." }, { status: 500 });
  }
}
