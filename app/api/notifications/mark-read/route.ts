import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveNotificationOwner } from '@/lib/notification-owner';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { notificationId, userId } = body;

    const owner = await resolveNotificationOwner(userId);
    if ("error" in owner) return NextResponse.json({ error: owner.error }, { status: owner.status });

    if (typeof notificationId !== "string" || !notificationId) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const changed = await prisma.notification.updateMany({
      where: { id: notificationId, userId: owner.userId },
      data: { read: true }
    });
    if (!changed.count) return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
    const updatedNotification = await prisma.notification.findFirst({
      where: { id: notificationId, userId: owner.userId }
    });
    if (!updatedNotification) return NextResponse.json({ error: 'Notification not found' }, { status: 404 });

    return NextResponse.json({ 
      notification: updatedNotification, 
      success: true 
    });
  } catch (error) {
    console.error('Error marking notification as read:', error);
    return NextResponse.json({ error: 'Failed to mark notification as read' }, { status: 500 });
  }
}