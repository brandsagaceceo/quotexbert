import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { matchesResolvedUserId, resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

function getAuthenticatedUserIds(user: {
  dbUserId: string;
  clerkUserId: string;
}): string[] {
  return [...new Set([user.dbUserId, user.clerkUserId])];
}

export async function GET(request: NextRequest) {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json(
        { error: authResult.error },
        { status: authResult.status },
      );
    }

    const { user } = authResult;
    const { searchParams } = new URL(request.url);
    const requestedUserId = searchParams.get("userId");

    if (
      requestedUserId &&
      !matchesResolvedUserId(requestedUserId, user)
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const userIds = getAuthenticatedUserIds(user);

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: { in: userIds } },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.notification.count({
        where: { userId: { in: userIds }, read: false },
      }),
    ]);

    return NextResponse.json({ notifications, unreadCount });
  } catch (error) {
    console.error("Error fetching notifications:", error);
    return NextResponse.json({ error: "Failed to fetch notifications" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json(
        { error: authResult.error },
        { status: authResult.status },
      );
    }

    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const { userId, notificationId, markAllAsRead } = body as {
      userId?: unknown;
      notificationId?: unknown;
      markAllAsRead?: unknown;
    };
    if (userId !== undefined && typeof userId !== "string") {
      return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
    }
    if (
      typeof userId === "string" &&
      !matchesResolvedUserId(userId, authResult.user)
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (markAllAsRead !== undefined && typeof markAllAsRead !== "boolean") {
      return NextResponse.json(
        { error: "Invalid mark-all flag" },
        { status: 400 },
      );
    }

    const userIds = getAuthenticatedUserIds(authResult.user);

    if (markAllAsRead === true) {
      await prisma.notification.updateMany({
        where: {
          userId: { in: userIds },
          read: false,
        },
        data: {
          read: true,
        },
      });

      return NextResponse.json({ success: true });
    }

    if (typeof notificationId !== "string" || !notificationId) {
      return NextResponse.json({ error: "Notification ID required" }, { status: 400 });
    }

    const notification = await prisma.notification.findFirst({
      where: {
        id: notificationId,
        userId: { in: userIds },
      },
    });

    if (!notification) {
      return NextResponse.json({ error: "Notification not found" }, { status: 404 });
    }

    const updatedNotification = await prisma.notification.update({
      where: { id: notificationId },
      data: { read: true },
    });

    return NextResponse.json({ success: true, notification: updatedNotification });
  } catch (error) {
    console.error("Error updating notifications:", error);
    return NextResponse.json({ error: "Failed to update notifications" }, { status: 500 });
  }
}
