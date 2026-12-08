import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { markStripeCreditReversalReviewed } from "@/lib/stripe-credit-reversal-review";

export const dynamic = 'force-dynamic';

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || 'brandsagaceo@gmail.com,quotexbert@gmail.com')
  .split(',')
  .map((e) => e.trim().toLowerCase());

export async function GET(request: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const adminUser = await prisma.user.findUnique({
      where: { clerkUserId: userId },
      select: { email: true },
    });
    if (!adminUser || !ADMIN_EMAILS.includes(adminUser.email.toLowerCase())) {
      return NextResponse.json({ error: 'Forbidden — admin only' }, { status: 403 });
    }

    const logs = await prisma.$queryRaw`
      SELECT id, type, "eventId", processed, error, "createdAt"
      FROM stripe_webhook_logs
      ORDER BY "createdAt" DESC
      LIMIT 20
    `;

    const reversalReviews = await prisma.stripeWebhookLog.findMany({
      where: { error: "STRIPE_CREDIT_REVERSAL_REVIEW_REQUIRED" },
      orderBy: { createdAt: "asc" },
      take: 100,
      select: { eventId: true, type: true, data: true, createdAt: true },
    });

    return NextResponse.json({ logs, reversalReviews });

  } catch (error) {
    console.error("[ADMIN] Error fetching webhook logs:", error);
    return NextResponse.json(
      { error: "Failed to fetch webhook logs" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Admin access required" }, { status: 403 });
    }
    const admin = await prisma.user.findUnique({
      where: { clerkUserId: userId },
      select: { id: true, email: true },
    });
    if (!admin || !ADMIN_EMAILS.includes(admin.email.toLowerCase())) {
      return NextResponse.json({ error: "Admin access required" }, { status: 403 });
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }
    if (
      !body ||
      typeof body !== "object" ||
      !("eventId" in body) ||
      typeof body.eventId !== "string" ||
      !body.eventId.trim() ||
      !("note" in body) ||
      typeof body.note !== "string" ||
      !body.note.trim() ||
      body.note.length > 1000
    ) {
      return NextResponse.json({ error: "Event ID and review note are required" }, { status: 400 });
    }
    const status = await markStripeCreditReversalReviewed({
      eventId: body.eventId.trim(),
      adminId: admin.id,
      note: body.note.trim(),
    });
    if (status !== "reviewed") {
      return NextResponse.json({ error: "Review is no longer pending" }, { status: 409 });
    }
    return NextResponse.json({ reviewed: true });
  } catch (error) {
    console.error("[ADMIN] Error recording payment reversal review:", error);
    return NextResponse.json({ error: "Unable to record review" }, { status: 500 });
  }
}
