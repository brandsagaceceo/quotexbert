/**
 * POST /api/quotes/[id]/action
 *
 * Homeowner-side quote actions: accept or request_changes.
 * Contractor-side status mutations (draft → sent) live in PUT /api/quotes/[id].
 *
 * Body:
 *   action   "accept" | "request_changes"  (required)
 *   note     string                        (required when action = "request_changes")
 *   userId   string                        (legacy caller field; ignored)
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { emitQuoteSignal } from '@/lib/quote-signals';
import { resolveAuthUser } from '@/lib/server-auth';
import { acceptQuoteForHomeowner } from '@/lib/quote-lifecycle';
import type { Prisma } from '@prisma/client';
import {
  canUseMarketplaceTestConversation,
  suppressExternalMarketplaceNotifications,
} from '@/lib/marketplace-test-isolation';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }

    const resolvedParams = await params;
    const quoteId = resolvedParams.id;

    const body = await request.json();
    const { action, note } = body;

    if (!action) {
      return NextResponse.json(
        { error: 'action is required' },
        { status: 400 }
      );
    }

    if (action !== 'accept' && action !== 'request_changes') {
      return NextResponse.json(
        { error: 'action must be "accept" or "request_changes"' },
        { status: 400 }
      );
    }

    if (action === 'request_changes' && (typeof note !== "string" || !note.trim())) {
      return NextResponse.json(
        { error: 'note is required when action is request_changes' },
        { status: 400 }
      );
    }

    const homeowner = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      select: { id: true, role: true, isActive: true, name: true, homeownerProfile: { select: { name: true } } },
    });
    if (!homeowner || homeowner.role !== "homeowner" || !homeowner.isActive) {
      return NextResponse.json({ error: 'Active homeowner access required' }, { status: 403 });
    }

    // Load quote and verify the caller is the homeowner for this conversation
    const quote = await prisma.quote.findUnique({
      where: { id: quoteId },
      include: {
        conversation: {
          select: {
            id: true,
            homeownerId: true,
            contractorId: true,
            job: {
              select: {
                id: true,
                title: true,
                homeownerId: true,
                isSeeded: true,
              },
            },
          },
        },
        contractor: { select: { id: true, name: true, email: true } },
      },
    });

    if (!quote) {
      return NextResponse.json({ error: 'Quote not found' }, { status: 404 });
    }

    if (
      quote.conversation.homeownerId !== homeowner.id ||
      quote.conversation.job.homeownerId !== homeowner.id ||
      quote.contractorId !== quote.conversation.contractorId ||
      quote.jobId !== quote.conversation.job.id
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (
      quote.conversation.job.isSeeded &&
      !canUseMarketplaceTestConversation(
        quote.conversation.job,
        quote.conversation,
      )
    ) {
      return NextResponse.json({ error: 'Quote not found' }, { status: 404 });
    }
    if (quote.status !== "sent") {
      return NextResponse.json({ error: "Only a sent quote can be actioned." }, { status: 409 });
    }

    const homeownerName = homeowner.homeownerProfile?.name || homeowner.name || 'Homeowner';
    const writeConversationMessage = async (tx: Prisma.TransactionClient, content: string) => {
      await tx.conversationMessage.create({
        data: {
          conversationId: quote.conversation.id,
          senderId: homeowner.id,
          senderRole: "homeowner",
          receiverId: quote.conversation.contractorId,
          receiverRole: "contractor",
          content,
          type: "text",
        },
      });
      await tx.conversation.update({
        where: { id: quote.conversation.id },
        data: { lastMessageAt: new Date() },
      });
    };

    if (action === 'accept') {
      const updated = await acceptQuoteForHomeowner({
        quoteId,
        jobId: quote.jobId,
        conversationId: quote.conversation.id,
        homeownerId: homeowner.id,
        contractorId: quote.conversation.contractorId,
        afterAcceptance: async (tx) => {
          await tx.notification.create({
            data: {
              userId: quote.conversation.contractorId,
              type: 'quote_accepted',
              title: 'Quote Accepted!',
              message: `Your quote for "${quote.conversation.job.title}" was accepted.`,
              relatedId: quoteId,
              relatedType: 'quote',
              payload: { leadId: quote.conversation.job.id },
            },
          });
          await writeConversationMessage(tx, `✅ Quote accepted: $${quote.totalCost.toLocaleString()}`);
        },
      });
      if (!updated) {
        return NextResponse.json(
          { error: "This quote or project has already been updated." },
          { status: 409 }
        );
      }

      // Email the contractor — mirrors the request_changes email leg below.
      // Previously missing entirely, so acceptance only ever reached the in-app bell.
      if (
        quote.contractor?.email &&
        !suppressExternalMarketplaceNotifications(quote.conversation.job)
      ) {
        try {
          const { sendQuoteAcceptedEmail } = await import('@/lib/email');
          await sendQuoteAcceptedEmail({
            contractor: { id: quote.contractor.id, email: quote.contractor.email, name: quote.contractor.name },
            homeownerName,
            jobTitle: quote.conversation.job.title,
            totalCost: quote.totalCost,
            leadId: quote.conversation.job.id,
          });
        } catch (e) {
          console.error('[quote action] accepted email failed', e);
        }
      }

      // Phase 6: learning signal
      void emitQuoteSignal({
        event: 'quote_accepted',
        quoteId,
        conversationId: quote.conversation.id,
        outcome: 'accepted',
        createdByRole: 'homeowner',
        isAcceptedVersion: true,
      }).catch((error: unknown) => console.error('[quote action] accepted signal failed', error));

      return NextResponse.json({ success: true, quote: updated });
    }

    // action === 'request_changes'
    // Store the homeowner's note on the quote (revisionNote) so the contractor
    // can read it when the LiveQuoteBuilder opens in revision mode.
    const updated = await prisma.$transaction(async (tx) => {
      const transition = await tx.quote.updateMany({
        where: {
          id: quoteId,
          jobId: quote.jobId,
          contractorId: quote.conversation.contractorId,
          conversationId: quote.conversation.id,
          status: "sent",
        },
        data: {
          status: 'revision_requested',
          revisionNote: note.trim(),
        },
      });
      if (transition.count !== 1) return null;
      const revisedQuote = await tx.quote.findUniqueOrThrow({ where: { id: quoteId } });
      await writeConversationMessage(tx, `📝 Quote change request for "${quote.title}":\n\n"${note.trim()}"\n\nPlease revise the quote and resubmit.`);
      await tx.notification.create({
        data: {
          userId: quote.conversation.contractorId,
          type: 'quote_revision_requested',
          title: 'Quote Changes Requested',
          message: `${homeownerName} requested changes on your quote for "${quote.conversation.job.title}": ${note.trim().substring(0, 120)}`,
          relatedId: quoteId,
          relatedType: 'quote',
          payload: { leadId: quote.conversation.job.id, quoteTitle: quote.title, note: note.trim().substring(0, 200) },
        },
      });
      return revisedQuote;
    });
    if (!updated) {
      return NextResponse.json(
        { error: "This quote has already been updated." },
        { status: 409 }
      );
    }

    // Email notification to contractor
    const contractorUser = await prisma.user.findUnique({
      where: { id: quote.conversation.contractorId },
      select: { email: true, name: true, contractorProfile: { select: { companyName: true } } },
    }).catch((error: unknown) => {
      console.error('[quote action] contractor email lookup failed', error);
      return null;
    });
    if (
      contractorUser?.email &&
      !suppressExternalMarketplaceNotifications(quote.conversation.job)
    ) {
      try {
        const { sendQuoteChangeRequestEmail } = await import('@/lib/email');
        await sendQuoteChangeRequestEmail(
          { email: contractorUser.email, name: contractorUser.contractorProfile?.companyName || contractorUser.name || 'Contractor' },
          homeownerName,
          quote.conversation.job.title,
          note.trim(),
          quote.conversation.job.id,
        );
      } catch (e) {
        console.error('[quote action] email failed', e);
      }
    }

    // Phase 6: learning signal
    void emitQuoteSignal({
      event: 'quote_revision_requested',
      quoteId,
      conversationId: quote.conversation.id,
      outcome: 'revision_requested',
      createdByRole: 'homeowner',
    }).catch((error: unknown) => console.error('[quote action] revision signal failed', error));

    return NextResponse.json({ success: true, quote: updated });
  } catch (error) {
    console.error('[POST /api/quotes/[id]/action] Error:', error);
    return NextResponse.json({ error: 'Failed to process quote action' }, { status: 500 });
  }
}
