import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  if (!(await resolveSeoAdmin())) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403, headers });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400, headers });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400, headers });
  }
  const input = body as Record<string, unknown>;
  if ((input.search !== undefined && typeof input.search !== "string") ||
      (input.cursor !== undefined && typeof input.cursor !== "string")) {
    return NextResponse.json({ error: "Invalid search or cursor." }, { status: 400, headers });
  }
  const search = typeof input.search === "string" ? input.search.trim() : "";
  const cursor = typeof input.cursor === "string" ? input.cursor.trim() : "";
  if (search.length > 254 || cursor.length > 128) {
    return NextResponse.json({ error: "Search or cursor is too long." }, { status: 400, headers });
  }
  const trialsReady = process.env.CONTRACTOR_TRIALS_DATABASE_READY === "true";
  try {
    const users = await prisma.user.findMany({
      where: {
        AND: [
          { OR: [
            { subscriptions: { some: {} } },
            { subscriptionPlan: { not: null } },
            { subscriptionStatus: { not: null } },
            ...(trialsReady ? [{ introductoryTrial: { isNot: null } }] : []),
          ] },
          ...(search ? [{ OR: [{ id: search }, { email: { equals: search, mode: "insensitive" as const } }] }] : []),
        ],
      },
      orderBy: { id: "asc" },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: 26,
      select: {
        id: true, email: true, name: true, role: true, isActive: true,
        subscriptionPlan: true, subscriptionStatus: true, subscriptionCurrentPeriodEnd: true,
        subscriptions: {
          orderBy: { id: "asc" }, take: 51,
          select: {
            id: true, category: true, status: true, currentPeriodEnd: true,
            trialStart: true, trialEnd: true, cancelAtPeriodEnd: true,
            canClaimLeads: true, canViewLeads: true, monthlyLeadLimit: true,
          },
        },
      },
    });
    const page = users.slice(0, 25);
    const trials = trialsReady && page.length
      ? await prisma.contractorIntroductoryTrial.findMany({
          where: { contractorId: { in: page.map((user) => user.id) } },
          select: { contractorId: true, proposedPlanId: true, status: true, trialStart: true, trialEnd: true },
        })
      : [];
    return NextResponse.json({
      subscribers: page.map((user) => ({
        ...user,
        subscriptionsTruncated: user.subscriptions.length > 50,
        subscriptions: user.subscriptions.slice(0, 50),
        introductoryTrial: trials.find((trial) => trial.contractorId === user.id) ?? null,
      })),
      trialsReady,
      nextCursor: users.length > 25 ? page[24]?.id ?? null : null,
    }, { headers });
  } catch (error) {
    console.error("[Admin subscribers] Unable to load local records", error);
    return NextResponse.json({ error: "Unable to load subscriber records." }, { status: 500, headers });
  }
}
