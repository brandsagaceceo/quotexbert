import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveNotificationOwner } from '@/lib/notification-owner';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { userId } = body;

    const owner = await resolveNotificationOwner(userId);
    if ("error" in owner) return NextResponse.json({ error: owner.error }, { status: owner.status });

    // Mark all notifications as read for the user
    await prisma.notification.updateMany({
      where: {
        userId: owner.userId,
        read: false
      },
      data: {
        read: true
      }
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error marking all notifications as read:', error);
    return NextResponse.json({ error: 'Failed to mark all notifications as read' }, { status: 500 });
  }
}