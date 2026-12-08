import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  canAccessLead,
  hasLeadCreditUnlock,
} from "@/lib/subscription-access";
import { isGodUser } from "@/lib/god-access";
import { sendJobAcceptedEmail } from "@/lib/email";
import { countPendingAcceptedLeads, MAX_PENDING_ACCEPTED_LEADS_PER_CONTRACTOR } from "@/lib/job-acceptance";
import { resolveAuthUser } from "@/lib/server-auth";
import { canDiscoverMarketplaceTestLead } from "@/lib/marketplace-test-isolation";

function parseAcceptedContractors(value: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }

    const contractorId = authResult.user.dbUserId;
    const { message }: { message?: unknown } = await request.json();
    if (message != null && typeof message !== "string") {
      return NextResponse.json({ error: "Message must be text" }, { status: 400 });
    }
    const acceptanceMessage = message?.trim() || null;
    const resolvedParams = await params;
    const jobId = resolvedParams.id;

    if (!jobId) {
      return NextResponse.json(
        { error: "Job ID is required" },
        { status: 400 }
      );
    }

    // Get the lead and check if it exists
    const currentLead = await prisma.lead.findUnique({
      where: { id: jobId },
      include: {
        homeowner: {
          select: { name: true, email: true }
        }
      }
    });

    if (!currentLead) {
      return NextResponse.json(
        { error: "Job not found" },
        { status: 404 }
      );
    }
    const isTestJob =
      currentLead.isSeeded &&
      canDiscoverMarketplaceTestLead(currentLead, contractorId);
    if (currentLead.isSeeded && !isTestJob) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }

    // Allow acceptance when status is open, claimed, or reviewing (up to 3 contractors)
    const acceptableStatuses = ['open', 'claimed', 'reviewing'];
    if (!acceptableStatuses.includes(currentLead.status)) {
      return NextResponse.json(
        { error: "This job is no longer accepting contractors" },
        { status: 400 }
      );
    }

    if (!currentLead.published) {
      return NextResponse.json(
        { error: "This job is not yet published" },
        { status: 400 }
      );
    }

    const contractor = await prisma.user.findUnique({
      where: { id: contractorId }
    });

    if (!contractor || contractor.role !== "contractor" || !contractor.isActive) {
      return NextResponse.json(
        { error: "Active contractor access required" },
        { status: 403 }
      );
    }
    if (currentLead.homeownerId === contractorId) {
      return NextResponse.json(
        { error: "You cannot accept your own job" },
        { status: 403 }
      );
    }

    // God users bypass subscription checks
    const isGod = isGodUser(contractor.email || "");
    
    // Use the authenticated DB id for all subsequent operations.
    const dbContractorId = contractor.id;
    if (!isGod && !isTestJob) {
      // Check if contractor has subscription for this category (only for non-god users)
      const hasAccess =
        (await canAccessLead(dbContractorId, currentLead.category)) ||
        (await hasLeadCreditUnlock(dbContractorId, currentLead.id));
      if (!hasAccess) {
        return NextResponse.json(
          {
            error:
              "You need an active subscription for this category or a credit unlock for this lead to accept jobs",
          },
          { status: 403 }
        );
      }
    }

    const pendingAcceptedLeads = await countPendingAcceptedLeads(dbContractorId, isTestJob);
    const acceptanceResult = await prisma.$transaction(async (tx) => {
      const latestLead = await tx.lead.findUnique({
        where: { id: jobId },
        select: {
          id: true,
          homeownerId: true,
          isSeeded: true,
          title: true,
          status: true,
          published: true,
          acceptedContractors: true,
          claimed: true,
          claimedBy: true,
          claimedAt: true,
          contractorId: true,
          maxContractors: true,
        },
      });

      if (
        !latestLead ||
        latestLead.isSeeded !== currentLead.isSeeded ||
        latestLead.homeownerId !== currentLead.homeownerId ||
        (latestLead.isSeeded &&
          !canDiscoverMarketplaceTestLead(latestLead, dbContractorId))
      ) {
        return { ok: false as const, error: "Job not found", status: 404 as const };
      }

      if (!acceptableStatuses.includes(latestLead.status) || !latestLead.published) {
        return { ok: false as const, error: "This job is no longer accepting contractors", status: 409 as const };
      }

      const acceptedContractors = parseAcceptedContractors(latestLead.acceptedContractors);
      const existingAcceptance = await tx.jobAcceptance.findUnique({
        where: {
          leadId_contractorId: { leadId: jobId, contractorId: dbContractorId },
        },
      });
      const alreadyAccepted = Boolean(
        existingAcceptance &&
        ['accepted', 'quoted', 'selected'].includes(existingAcceptance.status.toLowerCase()),
      );
      if (!alreadyAccepted) {
        if (acceptedContractors.includes(dbContractorId)) {
          return { ok: false as const, error: "You have already accepted this job", status: 400 as const };
        }
        if (pendingAcceptedLeads >= MAX_PENDING_ACCEPTED_LEADS_PER_CONTRACTOR) {
          return {
            ok: false as const,
            error: "You already have 3 pending accepted leads without submitted quotes. Submit a quote or withdraw from one of them to accept another job.",
            status: 400 as const,
          };
        }
        const activeAcceptanceCount = await tx.jobAcceptance.count({
          where: {
            leadId: jobId,
            status: { in: ["accepted", "quoted", "selected"] },
          },
        });
        if (Math.max(acceptedContractors.length, activeAcceptanceCount) >= latestLead.maxContractors) {
          return {
            ok: false as const,
            error: "This job has reached its contractor limit.",
            status: 409 as const,
          };
        }
      }

      const isFirstClaim = !alreadyAccepted && !latestLead.claimed && acceptedContractors.length === 0;
      const newStatus = latestLead.status === 'open' || latestLead.status === 'claimed'
        ? 'reviewing'
        : latestLead.status;
      const leadUpdate: {
        acceptedContractors: string;
        claimed: boolean;
        status: string;
        claimedBy?: string;
        claimedAt?: Date;
        contractorId?: string;
      } = {
        acceptedContractors: alreadyAccepted
          ? latestLead.acceptedContractors
          : JSON.stringify([...acceptedContractors, dbContractorId]),
        claimed: alreadyAccepted ? latestLead.claimed : true,
        status: alreadyAccepted ? latestLead.status : newStatus,
      };

      if (isFirstClaim) {
        leadUpdate.claimedBy = dbContractorId;
        leadUpdate.claimedAt = new Date();
        leadUpdate.contractorId = dbContractorId;
      }

      // Compare-and-set the observed lead state so concurrent accepts cannot
      // overwrite each other's acceptedContractors JSON or first-claim owner.
      const claimed = await tx.lead.updateMany({
        where: {
          id: jobId,
          status: latestLead.status,
          published: true,
          isSeeded: latestLead.isSeeded,
          homeownerId: latestLead.homeownerId,
          maxContractors: latestLead.maxContractors,
          title: latestLead.title,
          acceptedContractors: latestLead.acceptedContractors,
          claimed: latestLead.claimed,
          claimedBy: latestLead.claimedBy,
          claimedAt: latestLead.claimedAt,
          contractorId: latestLead.contractorId,
        },
        data: leadUpdate,
      });
      if (claimed.count !== 1) {
        return { ok: false as const, error: "This job was updated by another request. Refresh and try again.", status: 409 as const };
      }

      const acceptance = alreadyAccepted && existingAcceptance
        ? existingAcceptance
        : existingAcceptance
        ? await tx.jobAcceptance.update({
            where: { id: existingAcceptance.id },
            data: {
              message: acceptanceMessage,
              status: 'accepted',
              quoteAmount: null,
              estimatedDays: null,
            },
          })
        : await tx.jobAcceptance.create({
            data: {
              leadId: jobId,
              contractorId: dbContractorId,
              message: acceptanceMessage,
              status: "accepted",
            },
          });

      const conversation = await tx.conversation.upsert({
        where: {
          jobId_homeownerId_contractorId: {
            jobId,
            homeownerId: latestLead.homeownerId,
            contractorId: dbContractorId,
          },
        },
        update: {},
        create: {
          jobId,
          homeownerId: latestLead.homeownerId,
          contractorId: dbContractorId,
          status: "active",
        },
      });

      const existingConversationMessage = await tx.conversationMessage.findFirst({
        where: { conversationId: conversation.id },
        select: { id: true },
      });
      if (!existingConversationMessage) {
        await tx.conversationMessage.createMany({
          data: [
            {
              conversationId: conversation.id,
              senderId: dbContractorId,
              senderRole: "contractor",
              receiverId: latestLead.homeownerId,
              receiverRole: "homeowner",
              content: acceptance.message?.trim() || `Hello! I've accepted your project "${currentLead.title}". I'm interested in providing you with a quote. Let's discuss the details so I can give you an accurate estimate.`,
              type: "text",
            },
            {
              conversationId: conversation.id,
              senderId: latestLead.homeownerId,
              senderRole: "homeowner",
              receiverId: dbContractorId,
              receiverRole: "contractor",
              content: `Thank you for accepting my project! I look forward to discussing the details and receiving your quote for "${currentLead.title}".`,
              type: "text",
            },
          ],
        });
      }

      const existingNotification = alreadyAccepted && !existingConversationMessage
        ? await tx.notification.findFirst({
            where: {
              userId: latestLead.homeownerId,
              type: "JOB_ACCEPTED",
              relatedId: jobId,
              payload: { path: ["conversationId"], equals: conversation.id },
            },
            select: { id: true },
          })
        : null;
      if ((!alreadyAccepted || !existingConversationMessage) && !existingNotification) {
        await tx.notification.create({
          data: {
            userId: latestLead.homeownerId,
            type: "JOB_ACCEPTED",
            title: "Contractor Accepted Your Project!",
            message: `A professional contractor has accepted your project: "${currentLead.title}". Check your messages to discuss details and receive quotes.`,
            relatedId: jobId,
            relatedType: "job",
            payload: {
              conversationId: conversation.id,
              jobId,
              jobTitle: currentLead.title,
              contractorId: dbContractorId,
            }
          }
        });
      }
      return { ok: true as const, acceptance, conversation, alreadyAccepted };
    });

    if (!acceptanceResult.ok) {
      return NextResponse.json(
        { error: acceptanceResult.error },
        { status: acceptanceResult.status }
      );
    }

    const { acceptance, conversation, alreadyAccepted } = acceptanceResult;

    // Send email notification to homeowner using new email template
    if (!isTestJob && !alreadyAccepted) {
      try {
        const contractorProfile = await prisma.contractorProfile.findUnique({
          where: { userId: dbContractorId },
          select: { companyName: true, trade: true }
        });

        await sendJobAcceptedEmail(
          {
            id: currentLead.homeownerId,
            name: currentLead.homeowner.name || 'Homeowner',
            email: currentLead.homeowner.email,
          },
          {
            id: dbContractorId,
            name: contractor.name || contractor.email,
            companyName: contractorProfile?.companyName || contractor.name || contractor.email,
          },
          {
            id: currentLead.id,
            title: currentLead.title,
            category: currentLead.category,
          }
        );
      } catch (emailError) {
        console.error('Failed to send job accepted email to homeowner:', emailError);
        // Don't fail the request if email fails
      }
    }

    // NOTE: We intentionally do NOT create a notification for the contractor here.
    // The actor should not receive an in-app alert for their own action — the UI
    // (redirect to /messages and success toast) is sufficient feedback.

    return NextResponse.json({
      success: true,
      message: "Job accepted successfully! You can now send quotes through messages.",
      acceptance: {
        id: acceptance.id,
        status: acceptance.status,
        message: acceptance.message,
        createdAt: acceptance.createdAt
      },
      thread: { id: conversation.id },
      budget: currentLead.budget,
      pendingAcceptedLeads: pendingAcceptedLeads + (alreadyAccepted ? 0 : 1),
      redirectUrl: `/messages?conversationId=${conversation.id}`
    });

  } catch (error) {
    console.error("Error accepting job:", error);
    return NextResponse.json(
      { error: "Failed to accept job" },
      { status: 500 }
    );
  }
}