import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { authorizeCron } from '@/lib/cron-auth';
import { sendQuoteFollowUpReminders } from '@/lib/contractor-crm/quote-follow-up-reminders';
import { sendCustomerFollowUpReminders } from '@/lib/contractor-crm/customer-follow-up-reminders';

export async function POST(request: NextRequest) {
  const authError = authorizeCron(request);
  if (authError) return authError;
  try {
    // Find jobs posted more than 48 hours ago with no applications
    const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
    
    const jobsWithNoResponses = await prisma.lead.findMany({
      where: {
        createdAt: {
          lte: twoDaysAgo
        },
        status: 'open',
        published: true,
        isSeeded: false, // Never follow up on demo/seed data
        applications: {
          none: {}
        },
        // Check if we haven't sent a follow-up already
        followUpSent: {
          not: true
        }
      },
      select: { id: true, homeownerId: true, title: true }
    });

    console.log(`[AutoFollow-Up] Found ${jobsWithNoResponses.length} jobs with no responses`);

    // Send follow-up notifications for jobs with no responses
    for (const job of jobsWithNoResponses) {
      try {
        // Create in-app notification
        await prisma.notification.create({
          data: {
            userId: job.homeownerId,
            type: 'job_no_response',
            title: 'No contractors have responded yet',
            message: `Your job "${job.title}" hasn't received any bids yet. We've reached out to matching contractors in your area.`,
            relatedId: job.id,
            relatedType: 'job',
            read: false
          }
        });

        // Mark follow-up as sent
        await prisma.lead.update({
          where: { id: job.id },
          data: { followUpSent: true }
        });

        console.log(`[AutoFollow-Up] Sent no-response notification for job ${job.id}`);
      } catch (error) {
        console.error(`[AutoFollow-Up] Error sending notification for job ${job.id}:`, error);
      }
    }

    // Find jobs where contractors viewed but didn't bid
    const jobsViewedNoBid = await prisma.lead.findMany({
      where: {
        createdAt: {
          lte: twoDaysAgo
        },
        status: 'open',
        published: true,
        isSeeded: false, // Never follow up on demo/seed data
        viewCount: {
          gt: 0
        },
        applications: {
          none: {}
        },
        // Check if we haven't sent this specific follow-up
        viewedNoBidFollowUpSent: {
          not: true
        }
      },
      select: { id: true, homeownerId: true, title: true, viewCount: true }
    });

    console.log(`[AutoFollow-Up] Found ${jobsViewedNoBid.length} jobs viewed but no bids`);

    // Send follow-up notifications for jobs viewed but no bids
    for (const job of jobsViewedNoBid) {
      try {
        await prisma.notification.create({
          data: {
            userId: job.homeownerId,
            type: 'job_viewed_no_bid',
            title: 'Contractors viewed your job',
            message: `${job.viewCount} contractor${job.viewCount > 1 ? 's' : ''} viewed your job "${job.title}" but haven't bid yet. Try adding more photos or details to get faster quotes.`,
            relatedId: job.id,
            relatedType: 'job',
            read: false
          }
        });

        // Mark this follow-up as sent
        await prisma.lead.update({
          where: { id: job.id },
          data: { viewedNoBidFollowUpSent: true }
        });

        console.log(`[AutoFollow-Up] Sent viewed-no-bid notification for job ${job.id}`);
      } catch (error) {
        console.error(`[AutoFollow-Up] Error sending viewed-no-bid notification for job ${job.id}:`, error);
      }
    }

    let quoteReminders: { sent: number; failed: number } | null;
    let customerReminders: { sent: number; failed: number } | null;
    try {
      quoteReminders = await sendQuoteFollowUpReminders();
      customerReminders = await sendCustomerFollowUpReminders();
    } catch (error) {
      console.error('[AutoFollow-Up] Reminder check failed', { errorType: error instanceof Error ? error.name : 'UnknownError' });
      return NextResponse.json({ success: false, error: 'Reminder check failed; other follow-ups may already have completed.' }, { status: 500 });
    }
    return NextResponse.json({
      success: !quoteReminders?.failed && !customerReminders?.failed,
      noResponseJobs: jobsWithNoResponses.length,
      viewedNoBidJobs: jobsViewedNoBid.length,
      quoteReminders,
      customerReminders,
      message: 'Contractor follow-up check completed'
    }, { status: quoteReminders?.failed || customerReminders?.failed ? 207 : 200 });

  } catch (error) {
    console.error('[AutoFollow-Up] Error:', error);
    return NextResponse.json(
      { error: 'Follow-up check failed' },
      { status: 500 }
    );
  }
}

// Allow manual trigger via GET for testing
export async function GET(request: NextRequest) {
  return POST(request);
}
