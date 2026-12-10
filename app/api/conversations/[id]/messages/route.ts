import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { sendEmailNotification } from "@/lib/email-notifications";
import { updateContractorResponseTime } from "@/lib/responseTime";
import { resolveAuthUser } from "@/lib/server-auth";
import { isConversationMessagePair } from "@/lib/messaging-access";
import {
  canUseMarketplaceTestConversation,
  suppressExternalMarketplaceNotifications,
} from "@/lib/marketplace-test-isolation";
import { processContractorAutoPilotMessage } from "@/lib/contractor-autopilot/runner";
import { canUploadConversationImages, conversationImageFromAttachments } from "@/lib/conversations/attachments";
import { validateOriginalPhoto } from "@/lib/image-optimization";
import { uploadConversationImage } from "@/lib/upload";

function matchesImageRequest(
  message: { conversationId: string; senderId: string; receiverId: string; type: string; attachments: string },
  conversationId: string,
  senderId: string,
  receiverId: string,
  fingerprint: string,
  contentType: string,
) {
  const pathname = conversationImageFromAttachments(message.attachments, conversationId);
  const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  return message.conversationId === conversationId && message.senderId === senderId &&
    message.receiverId === receiverId && message.type === "image" &&
    Boolean(pathname?.endsWith(`_${fingerprint}.${extension}`));
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await resolveAuthUser();
    if ('error' in authResult) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }
    const { dbUserId } = authResult.user;
    const resolvedParams = await params;
    const conversationId = resolvedParams.id;

    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        homeownerId: true,
        contractorId: true,
        job: { select: { homeownerId: true, isSeeded: true, title: true } },
      },
    });
    if (!conversation) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }
    if (dbUserId !== conversation.homeownerId && dbUserId !== conversation.contractorId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (
      conversation.job.isSeeded &&
      !canUseMarketplaceTestConversation(conversation.job, conversation)
    ) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    // Get all messages for this exact conversation
    const messages = await prisma.conversationMessage.findMany({
      where: {
        conversationId: conversationId
      },
      include: {
        sender: {
          select: {
            id: true,
            email: true,
            name: true,
            role: true
          }
        },
        receiver: {
          select: {
            id: true,
            email: true,
            name: true,
            role: true
          }
        }
      },
      orderBy: {
        createdAt: "asc"
      }
    });

    return NextResponse.json(messages, {
      headers: { "X-Conversation-Image-Uploads": canUploadConversationImages() ? "enabled" : "disabled" },
    });

  } catch (error) {
    console.error("Error fetching conversation messages:", error);
    return NextResponse.json(
      { error: "Failed to fetch messages" },
      { status: 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await resolveAuthUser();
    if ('error' in authResult) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }
    const { dbUserId } = authResult.user;
    const resolvedParams = await params;
    const conversationId = resolvedParams.id;
    let body: { senderId?: unknown; receiverId?: unknown; content?: unknown; type?: unknown; requestId?: unknown };
    let imageFile: File | null = null;
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      if (!canUploadConversationImages()) {
        return NextResponse.json({ error: "Image attachments are not enabled." }, { status: 503 });
      }
      const form = await request.formData();
      const image = form.get("image");
      if (!(image instanceof File)) {
        return NextResponse.json({ error: "An image is required." }, { status: 400 });
      }
      imageFile = image;
      body = { senderId: form.get("senderId"), receiverId: form.get("receiverId"), content: form.get("content"), requestId: form.get("requestId"), type: "image" };
    } else {
      body = await request.json();
    }
    
    const { senderId, receiverId, content, type = 'text' } = body;

    if (typeof senderId !== "string" || !senderId || typeof receiverId !== "string" || !receiverId ||
      typeof content !== "string" || (!content && !imageFile) || typeof type !== "string") {
      return NextResponse.json(
        { error: "Missing required fields: senderId, receiverId, content" },
        { status: 400 }
      );
    }

    // Get conversation to validate and determine roles
    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        homeowner: true,
        contractor: true,
        job: true
      }
    });

    if (!conversation) {
      return NextResponse.json(
        { error: "Conversation not found" },
        { status: 404 }
      );
    }
    if (
      conversation.job.isSeeded &&
      !canUseMarketplaceTestConversation(conversation.job, conversation)
    ) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    const [requestedSender, requestedReceiver] = await Promise.all([
      prisma.user.findFirst({
        where: { OR: [{ id: senderId }, { clerkUserId: senderId }] },
        select: { id: true },
      }),
      prisma.user.findFirst({
        where: { OR: [{ id: receiverId }, { clerkUserId: receiverId }] },
        select: { id: true },
      }),
    ]);

    // Verify the requested sender maps to the session identity and both
    // participants belong to this exact contractor-specific conversation.
    if (!requestedSender || requestedSender.id !== dbUserId || !requestedReceiver ||
        !isConversationMessagePair(dbUserId, requestedReceiver.id, conversation)) {
      return NextResponse.json(
        { error: "Forbidden" },
        { status: 403 }
      );
    }

    // Determine roles
    const senderRole = dbUserId === conversation.homeownerId ? 'homeowner' : 'contractor';
    const receiverRole = requestedReceiver.id === conversation.homeownerId ? 'homeowner' : 'contractor';

    // Create message
    let imagePath: string | null = null;
    let requestId: string | null = null;
    let fingerprint: string | null = null;
    if (imageFile) {
      if (typeof body.requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId)) {
        return NextResponse.json({ error: "A valid image request ID is required." }, { status: 400 });
      }
      requestId = body.requestId.toLowerCase();
      if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(imageFile.type) ||
        imageFile.size === 0 || imageFile.size > 5 * 1024 * 1024) {
        return NextResponse.json({ error: "Choose a JPEG, PNG or WebP image up to 5 MB." }, { status: 400 });
      }
      const imageBytes = Buffer.from(await imageFile.arrayBuffer());
      try {
        await validateOriginalPhoto(imageBytes, 5 * 1024 * 1024, imageFile.type);
      } catch (error) {
        console.error("[CONVERSATION IMAGE] Image validation failed", {
          errorType: error instanceof Error ? error.name : "UnknownError",
        });
        return NextResponse.json({ error: "The image could not be validated." }, { status: 400 });
      }
      fingerprint = createHash("sha256").update(JSON.stringify([content, imageFile.type])).update("\0").update(imageBytes).digest("hex");
      const existing = await prisma.conversationMessage.findUnique({
        where: { id: requestId },
        include: {
          sender: { select: { id: true, email: true, name: true, role: true } },
          receiver: { select: { id: true, email: true, name: true, role: true } },
        },
      });
      if (existing) {
        if (!matchesImageRequest(existing, conversationId, dbUserId, requestedReceiver.id, fingerprint, imageFile.type)) {
          return NextResponse.json({ error: "This image request ID is already in use." }, { status: 409 });
        }
        return NextResponse.json(existing);
      }
      imagePath = await uploadConversationImage(imageBytes, conversationId, imageFile.type, fingerprint);
    }

    let message;
    try {
      const createArgs = {
        data: {
          conversationId,
          ...(requestId ? { id: requestId } : {}),
          senderId: dbUserId,
          senderRole,
          receiverId: requestedReceiver.id,
          receiverRole,
          content: imageFile && !content.trim() ? "Photo" : content,
          type,
          ...(imagePath ? { attachments: JSON.stringify([imagePath]) } : {}),
        },
        include: {
          sender: { select: { id: true, email: true, name: true, role: true } },
          receiver: { select: { id: true, email: true, name: true, role: true } },
        },
      } as const;
      if (imagePath) {
        message = await prisma.$transaction(async (tx) => {
          const created = await tx.conversationMessage.create(createArgs);
          await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: new Date() } });
          return created;
        });
      } else {
        message = await prisma.conversationMessage.create(createArgs);
      }
    } catch (error) {
      if (imagePath) {
        console.error("[CONVERSATION IMAGE] Message write failed; image retained for reconciliation");
        if (requestId && fingerprint && imageFile) {
          const existing = await prisma.conversationMessage.findUnique({
            where: { id: requestId },
            include: {
              sender: { select: { id: true, email: true, name: true, role: true } },
              receiver: { select: { id: true, email: true, name: true, role: true } },
            },
          });
          if (existing) {
            if (matchesImageRequest(existing, conversationId, dbUserId, requestedReceiver.id, fingerprint, imageFile.type)) {
              return NextResponse.json(existing);
            }
            return NextResponse.json({ error: "This image request ID is already in use." }, { status: 409 });
          }
        }
      }
      throw error;
    }

    // Update conversation lastMessageAt
    if (!imagePath) {
      await prisma.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: new Date() }
      });
    }

    // Fetch receiver notification preferences (default true if not found)
    const receiverPrefs = await prisma.user.findUnique({
      where: { id: requestedReceiver.id },
      select: { notifyMessageInApp: true, notifyMessageEmail: true }
    }).catch(() => null);

    // Create in-app notification for receiver (skipped if opted out)
    if (receiverPrefs?.notifyMessageInApp !== false) {
      try {
        await prisma.notification.create({
          data: {
            userId: requestedReceiver.id,
            type: 'NEW_MESSAGE',
            title: `New message from ${message.sender.name || 'User'}`,
            message: message.content.substring(0, 100) + (message.content.length > 100 ? '...' : ''),
            payload: {
              conversationId,
              messageId: message.id,
              senderId: dbUserId,
              senderName: message.sender.name || message.sender.email
            },
            read: false
          }
        });
      } catch (notificationError) {
        console.error('Failed to create in-app notification:', notificationError);
      }
    }

    // Send email notification to receiver (skipped if opted out)
    if (
      !suppressExternalMarketplaceNotifications(conversation.job) &&
      receiverPrefs?.notifyMessageEmail !== false
    ) {
      try {
        const conversationUrl = `${process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL || 'https://www.quotexbert.com'}/messages/${conversationId}`;
        
        await sendEmailNotification({
          type: 'message_received',
          toEmail: message.receiver.email || '',
          data: {
            recipientId: requestedReceiver.id,
            recipientName: message.receiver.name || null,
            senderName: message.sender.name || message.sender.email,
            jobTitle: conversation.job?.title || 'Job Conversation',
            messagePreview: message.content.substring(0, 100),
            conversationId,
            conversationUrl
          }
        });
        console.log(`📧 Email notification sent to ${message.receiver.email}`);
      } catch (emailError) {
        console.error('Failed to send email notification:', emailError);
        // Don't fail the request if email fails
      }
    }

    if (!imageFile && senderRole === "homeowner" && receiverRole === "contractor") {
      try {
        await processContractorAutoPilotMessage({
          conversationId,
          inboundMessageId: message.id,
        });
      } catch (autoPilotError) {
        console.error("[CONTRACTOR AUTOPILOT] Message processing failed", {
          errorType:
            autoPilotError instanceof Error
              ? autoPilotError.name
              : "UnknownError",
        });
      }
    }

    // Update contractor response time metrics if contractor sent the message
    if (senderRole === 'contractor' && !conversation.job.isSeeded) {
      try {
        // Run asynchronously without blocking the response
        updateContractorResponseTime(dbUserId).catch(err => {
          console.error('Error updating contractor response time:', err);
        });
      } catch (responseTimeError) {
        console.error('Failed to trigger response time update:', responseTimeError);
        // Don't fail the request if this fails
      }
    }

    return NextResponse.json(message, { status: 201 });

  } catch (error) {
    console.error("Error creating message:", error);
    return NextResponse.json(
      { error: "Failed to create message" },
      { status: 500 }
    );
  }
}