import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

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
  if (!admin) return NextResponse.json({ error: 'Admin access required' }, { status: 403, headers });
  try {
    const pricingData = await prisma.leadPricing.findMany({
      orderBy: [{ trade: "asc" }, { city: "asc" }],
    });

    return NextResponse.json(pricingData, { headers });
  } catch (error) {
    console.error("Error fetching lead pricing:", error);
    return NextResponse.json(
      { error: "Failed to fetch lead pricing" },
      { status: 500, headers },
    );
  }
}

export async function POST() {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: 'Admin access required' }, { status: 403, headers });
  return NextResponse.json(
    { error: "Pricing changes are unavailable until approval and durable auditing are implemented." },
    { status: 503, headers },
  );
}

export async function DELETE() {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: 'Admin access required' }, { status: 403, headers });
  return NextResponse.json(
    { error: "Pricing changes are unavailable until approval and durable auditing are implemented." },
    { status: 503, headers },
  );
}
