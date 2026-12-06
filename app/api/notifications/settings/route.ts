import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

const PREF_SELECT = {
  notifyJobEmail: true,
  notifyJobInApp: true,
  notifyMessageEmail: true,
  notifyMessageInApp: true,
  notifyMarketingEmail: true,
} as const;

// GET — fetch current user notification preferences
export async function GET(request: NextRequest) {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }

    const { searchParams } = new URL(request.url);
    const userId = searchParams.get("userId");
    if (!userId) {
      return NextResponse.json({ error: "userId is required" }, { status: 400 });
    }
    if (
      userId !== authResult.user.dbUserId &&
      userId !== authResult.user.clerkUserId
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const user = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      select: { id: true, ...PREF_SELECT },
    });
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const { id: _id, ...prefs } = user;
    return NextResponse.json(prefs);
  } catch (error) {
    console.error("[NOTIFICATION SETTINGS] GET error:", error);
    return NextResponse.json({ error: "Failed to load settings" }, { status: 500 });
  }
}

// PATCH — update notification preferences
export async function PATCH(request: NextRequest) {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }

    const body = await request.json();
    const { userId, ...prefs } = body;

    if (!userId) {
      return NextResponse.json({ error: "userId is required" }, { status: 400 });
    }
    if (
      userId !== authResult.user.dbUserId &&
      userId !== authResult.user.clerkUserId
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Only allow known preference fields
    const allowed = [
      "notifyJobEmail",
      "notifyJobInApp",
      "notifyMessageEmail",
      "notifyMessageInApp",
      "notifyMarketingEmail",
    ] as const;

    const data: Record<string, boolean> = {};
    for (const key of allowed) {
      if (typeof prefs[key] === "boolean") {
        data[key] = prefs[key];
      }
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "No valid preferences provided" }, { status: 400 });
    }

    const updated = await prisma.user.update({
      where: { id: authResult.user.dbUserId },
      data,
      select: PREF_SELECT,
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error("[NOTIFICATION SETTINGS] PATCH error:", error);
    return NextResponse.json({ error: "Failed to update settings" }, { status: 500 });
  }
}
