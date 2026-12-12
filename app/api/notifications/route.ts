import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveNotificationOwner } from "@/lib/notification-owner";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const owner = await resolveNotificationOwner(searchParams.get("userId"));
    if ("error" in owner) return NextResponse.json({ error: owner.error }, { status: owner.status });

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: owner.userId },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.notification.count({
        where: { userId: owner.userId, read: false },
      }),
    ]);

    return NextResponse.json({ notifications, unreadCount }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Error fetching notifications:", error);
    return NextResponse.json({ error: "Failed to fetch notifications" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { userId, notificationId, markAllAsRead } = body;

    const owner = await resolveNotificationOwner(userId);
    if ("error" in owner) return NextResponse.json({ error: owner.error }, { status: owner.status });

    if (markAllAsRead === true) {
      await prisma.notification.updateMany({
        where: {
          userId: owner.userId,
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

    const changed = await prisma.notification.updateMany({
      where: { id: notificationId, userId: owner.userId },
      data: { read: true },
    });
    if (!changed.count) return NextResponse.json({ error: "Notification not found" }, { status: 404 });
    const updatedNotification = await prisma.notification.findFirst({
      where: { id: notificationId, userId: owner.userId },
    });
    if (!updatedNotification) return NextResponse.json({ error: "Notification not found" }, { status: 404 });
    return NextResponse.json({ success: true, notification: updatedNotification });
  } catch (error) {
    console.error("Error updating notifications:", error);
    return NextResponse.json({ error: "Failed to update notifications" }, { status: 500 });
  }
}
