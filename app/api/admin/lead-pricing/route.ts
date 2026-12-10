import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || 'brandsagaceo@gmail.com,quotexbert@gmail.com')
  .split(',')
  .map((e) => e.trim().toLowerCase());

async function requireAdmin() {
  const result = await resolveAuthUser();
  if ("error" in result || !ADMIN_EMAILS.includes(result.user.email.toLowerCase())) {
    return null;
  }
  return result.user;
}

// Get all lead pricing
export async function GET() {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
  try {
    const pricingData = await prisma.leadPricing.findMany({
      orderBy: [{ trade: "asc" }, { city: "asc" }],
    });

    return NextResponse.json(pricingData);
  } catch (error) {
    console.error("Error fetching lead pricing:", error);
    return NextResponse.json(
      { error: "Failed to fetch lead pricing" },
      { status: 500 },
    );
  }
}

// Create or update lead pricing
export async function POST(request: NextRequest) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const input = body as Record<string, unknown>;
    const trade = typeof input.trade === "string" ? input.trade.trim() : "";
    const city = input.city === undefined
      ? "default"
      : typeof input.city === "string" ? input.city.trim() : "";
    const priceCents = input.priceCents;
    if (
      !trade || !city || typeof priceCents !== "number" ||
      !Number.isSafeInteger(priceCents) || priceCents <= 0 ||
      priceCents > 2_147_483_647
    ) {
      return NextResponse.json(
        { error: "Trade, city and a positive whole-number price in cents are required" },
        { status: 400 },
      );
    }

    await prisma.leadPricing.upsert({
      where: { trade_city: { trade, city } },
      create: { trade, city, priceCents },
      update: { priceCents },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json(
        { error: "The pricing rule conflicts with an existing trade or city." },
        { status: 409 },
      );
    }
    console.error("Error creating/updating lead pricing:", error);
    return NextResponse.json(
      { error: "Failed to save lead pricing" },
      { status: 500 },
    );
  }
}

// Delete lead pricing
export async function DELETE(request: NextRequest) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
  try {
    const { searchParams } = new URL(request.url);
    const trade = searchParams.get("trade")?.trim();
    const cityParam = searchParams.get("city");
    const city = cityParam === null ? "default" : cityParam.trim();

    if (!trade || !city) {
      return NextResponse.json({ error: "Trade and city are required" }, { status: 400 });
    }

    await prisma.leadPricing.deleteMany({ where: { trade, city } });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting lead pricing:", error);
    return NextResponse.json(
      { error: "Failed to delete lead pricing" },
      { status: 500 },
    );
  }
}
