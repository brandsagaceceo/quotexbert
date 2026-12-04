import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { stripe } from "@/lib/stripe";
import { prisma } from "@/lib/prisma";
import type Stripe from "stripe";
import { activateCheckoutSubscription, getSubscriptionBillingPeriod } from "@/lib/subscription-activation";
import { TIER_PRICING } from "@/lib/subscription-plans";
import { isBillingFeatureEnabled } from "@/lib/billing-feature-flags";
import {
  grantLeadCreditsInTransaction,
  LeadCreditWalletError,
} from "@/lib/lead-credit-wallet";
import { grantAiCreditsInTransaction } from "@/lib/ai-credit-wallet";
import {
  sendSubscriptionCreatedEmail,
  sendSubscriptionCancelledEmail,
  sendPaymentFailedEmail,
  sendSubscriptionRenewalEmail,
} from "@/lib/email";

const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET!;

export async function POST(request: NextRequest) {
  let event: Stripe.Event | undefined;
  try {
    const body = await request.text();
    const headersList = await headers();
    const signature = headersList.get("stripe-signature")!;

    try {
      event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
    } catch (err) {
      console.error("Webhook signature verification failed:", err);
      return NextResponse.json(
        { error: "Invalid signature" },
        { status: 400 }
      );
    }

    // Log webhook event for admin dashboard (using raw SQL to avoid schema sync issues)
    try {
      await prisma.$executeRaw`
        INSERT INTO stripe_webhook_logs (id, type, "eventId", processed, "createdAt")
        VALUES (gen_random_uuid()::text, ${event.type}, ${event.id}, false, NOW())
        ON CONFLICT ("eventId") DO NOTHING
      `;
    } catch (logError) {
      console.error('Failed to log webhook event:', logError);
      // Continue processing even if logging fails
    }

    // Handle the event
    switch (event.type) {
      case 'checkout.session.completed':
        await handleCheckoutSessionCompleted(event.data.object);
        break;

      case 'checkout.session.async_payment_succeeded':
        await handleCheckoutSessionCompleted(event.data.object);
        break;

      case 'checkout.session.async_payment_failed':
        await handleCheckoutSessionFailed(event.data.object, "payment_failed");
        break;

      case 'checkout.session.expired':
        await handleCheckoutSessionFailed(event.data.object, "expired");
        break;

      case 'customer.subscription.created':
        await handleSubscriptionCreated(event.data.object);
        break;

      case 'customer.subscription.updated':
        await handleSubscriptionUpdated(event.data.object);
        break;

      case 'customer.subscription.deleted':
        await handleSubscriptionDeleted(event.data.object);
        break;

      case 'invoice.payment_succeeded':
        await handleInvoicePaymentSucceeded(event.data.object);
        break;

      case 'invoice.payment_failed':
        await handleInvoicePaymentFailed(event.data.object);
        break;

      case 'customer.subscription.trial_will_end':
        await handleTrialWillEnd(event.data.object);
        break;

      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    // Mark webhook as processed
    try {
      await prisma.$executeRaw`
        UPDATE stripe_webhook_logs
        SET processed = true
        WHERE "eventId" = ${event.id}
      `;
    } catch (updateError) {
      console.error('Failed to mark webhook as processed:', updateError);
    }

    return NextResponse.json({ received: true });

  } catch (error) {
    console.error("Webhook processing error:", error);
    
    if (event?.id) {
      try {
        await prisma.$executeRaw`
          UPDATE stripe_webhook_logs
          SET error = ${(error as Error).message || 'Unknown error'}
          WHERE "eventId" = ${event.id}
        `;
      } catch (logError) {
        console.error('Failed to log webhook error:', logError);
      }
    }
    
    return NextResponse.json(
      { error: "Webhook processing failed" },
      { status: 500 }
    );
  }
}

// Handle checkout session completed (new tier-based subscriptions)
async function handleCheckoutSessionCompleted(session: Stripe.Checkout.Session) {
  try {
    if (session.mode === "payment") {
      if (session.metadata?.kind === "lead_credit_purchase") {
        await handleLeadCreditPurchaseCompleted(session);
      } else if (session.metadata?.kind === "ai_credit_purchase") {
        await handleAiCreditPurchaseCompleted(session);
      }
      return;
    }
    if (session.mode !== "subscription") return;
    if (session.metadata?.kind === "trade_subscription") return;
    console.log("[STRIPE WEBHOOK] Checkout session completed:", session.id);
    const result = await activateCheckoutSubscription(session);
    const { contractorId } = result;
    const tierName = result.tier ? TIER_PRICING[result.tier].name : "Category";
    const normalizedTier = result.tier?.toUpperCase() ?? "LEGACY";

    const foundingOfferApplied = session.metadata?.foundingOfferApplied === "true";
    const notificationMessage = `Your ${tierName} subscription is confirmed with ${result.categories.length} categories activated. Review billing for charges and renewal terms.${foundingOfferApplied ? " Your founding offer terms are recorded in checkout and billing history." : ""}`;

    await prisma.notification.create({
      data: {
        userId: contractorId,
        type: 'SUBSCRIPTION_CREATED',
        title: 'Subscription Activated! 🎉',
        message: notificationMessage,
        read: false
      }
    });

    console.log(`[STRIPE WEBHOOK] Confirmed ${normalizedTier} subscription for contractor ${contractorId}`);

    // Send subscription confirmation email
    const contractorEmailUser = await prisma.user.findUnique({
      where: { id: contractorId },
      select: { id: true, email: true, name: true, displayName: true, selectedCategories: true, subscriptionCurrentPeriodEnd: true }
    });
    if (contractorEmailUser?.email) {
      let activatedCategories: string[] = [];
      try { activatedCategories = JSON.parse(contractorEmailUser.selectedCategories || '[]'); } catch {}
      await sendSubscriptionCreatedEmail({
        contractor: { id: contractorEmailUser.id, email: contractorEmailUser.email, name: contractorEmailUser.displayName ?? contractorEmailUser.name },
        tier: normalizedTier,
        categories: activatedCategories,
        nextBillingDate: contractorEmailUser.subscriptionCurrentPeriodEnd,
      }).catch(err => console.error('[EMAIL] sendSubscriptionCreatedEmail error:', err));
    }

  } catch (error) {
    console.error("[STRIPE WEBHOOK] Error handling checkout session completed:", error);
    throw error;
  }
}

function getStripeObjectId(
  value: string | { id: string } | null,
): string | null {
  if (typeof value === "string") return value;
  return value?.id ?? null;
}

async function handleLeadCreditPurchaseCompleted(
  session: Stripe.Checkout.Session,
) {
  const purchaseId = session.metadata?.purchaseId;
  const contractorId = session.metadata?.contractorId;
  const packageId = session.metadata?.packageId;
  if (
    session.status !== "complete" ||
    session.payment_status !== "paid" ||
    !purchaseId ||
    !contractorId ||
    !packageId
  ) {
    throw new Error("Paid lead-credit checkout metadata is incomplete.");
  }

  const lineItems = await stripe.checkout.sessions.listLineItems(session.id, {
    limit: 2,
  });
  if (lineItems.data.length !== 1) {
    throw new Error("Lead-credit checkout must contain exactly one line item.");
  }
  const lineItem = lineItems.data[0];
  if (!lineItem) {
    throw new Error("Lead-credit checkout line item is missing.");
  }
  const linePriceId =
    typeof lineItem.price === "string" ? lineItem.price : lineItem.price?.id;
  const sessionCustomerId = getStripeObjectId(session.customer);
  const paymentIntentId = getStripeObjectId(session.payment_intent);

  await prisma.$transaction(async (transaction) => {
    const purchase = await transaction.leadCreditPurchase.findUnique({
      where: { id: purchaseId },
    });
    if (
      !purchase ||
      purchase.contractorId !== contractorId ||
      purchase.packageId !== packageId ||
      purchase.stripePriceId !== linePriceId ||
      lineItem.quantity !== 1 ||
      purchase.amountCents !== session.amount_total ||
      purchase.currency !== session.currency
    ) {
      throw new Error("Paid lead-credit checkout does not match its saved purchase.");
    }
    if (purchase.status === "paid") return;
    if (purchase.status !== "pending" || !sessionCustomerId) {
      throw new Error("Lead-credit purchase is not eligible for fulfillment.");
    }

    const contractor = await transaction.user.findUnique({
      where: { id: contractorId },
      include: { billing: { select: { stripeCustomerId: true } } },
    });
    if (
      !contractor ||
      contractor.role !== "contractor" ||
      !contractor.isActive ||
      (contractor.stripeCustomerId &&
        contractor.stripeCustomerId !== sessionCustomerId) ||
      (contractor.billing?.stripeCustomerId &&
        contractor.billing.stripeCustomerId !== sessionCustomerId) ||
      (!contractor.stripeCustomerId &&
        !contractor.billing?.stripeCustomerId)
    ) {
      throw new Error("Lead-credit checkout customer ownership could not be verified.");
    }

    await grantLeadCreditsInTransaction(transaction, {
      contractorId,
      bucket: "purchased",
      amount: purchase.credits,
      reason: "purchase",
      idempotencyKey: `lead_credit_purchase:${purchase.id}`,
      referenceId: purchase.id,
    });
    await transaction.leadCreditPurchase.update({
      where: { id: purchase.id },
      data: {
        status: "paid",
        checkoutSessionId: session.id,
        stripePaymentIntentId: paymentIntentId,
        paidAt: new Date(),
        failureReason: null,
      },
    });
  });
}

async function handleAiCreditPurchaseCompleted(
  session: Stripe.Checkout.Session,
) {
  const purchaseId = session.metadata?.purchaseId;
  const contractorId = session.metadata?.contractorId;
  const packageId = session.metadata?.packageId;
  if (
    session.status !== "complete" ||
    session.payment_status !== "paid" ||
    !purchaseId ||
    !contractorId ||
    !packageId
  ) {
    throw new Error("Paid AI-credit checkout metadata is incomplete.");
  }

  const lineItems = await stripe.checkout.sessions.listLineItems(session.id, {
    limit: 2,
  });
  if (lineItems.data.length !== 1) {
    throw new Error("AI-credit checkout must contain exactly one line item.");
  }
  const lineItem = lineItems.data[0];
  if (!lineItem) throw new Error("AI-credit checkout line item is missing.");
  const linePriceId =
    typeof lineItem.price === "string" ? lineItem.price : lineItem.price?.id;
  const sessionCustomerId = getStripeObjectId(session.customer);
  const paymentIntentId = getStripeObjectId(session.payment_intent);

  await prisma.$transaction(async (transaction) => {
    const purchase = await transaction.aiCreditPurchase.findUnique({
      where: { id: purchaseId },
    });
    if (
      !purchase ||
      purchase.contractorId !== contractorId ||
      purchase.packageId !== packageId ||
      purchase.stripePriceId !== linePriceId ||
      lineItem.quantity !== 1 ||
      purchase.amountCents !== session.amount_total ||
      purchase.currency !== session.currency
    ) {
      throw new Error("Paid AI-credit checkout does not match its saved purchase.");
    }
    if (purchase.status === "paid") return;
    if (purchase.status !== "pending" || !sessionCustomerId) {
      throw new Error("AI-credit purchase is not eligible for fulfillment.");
    }

    const contractor = await transaction.user.findUnique({
      where: { id: contractorId },
      include: { billing: { select: { stripeCustomerId: true } } },
    });
    if (
      !contractor ||
      contractor.role !== "contractor" ||
      !contractor.isActive ||
      (contractor.stripeCustomerId &&
        contractor.stripeCustomerId !== sessionCustomerId) ||
      (contractor.billing?.stripeCustomerId &&
        contractor.billing.stripeCustomerId !== sessionCustomerId) ||
      (!contractor.stripeCustomerId &&
        !contractor.billing?.stripeCustomerId)
    ) {
      throw new Error("AI-credit checkout customer ownership could not be verified.");
    }

    await grantAiCreditsInTransaction(transaction, {
      contractorId,
      amount: purchase.credits,
      idempotencyKey: `ai_credit_purchase:${purchase.id}`,
      purchaseId: purchase.id,
    });
    await transaction.aiCreditPurchase.update({
      where: { id: purchase.id },
      data: {
        status: "paid",
        checkoutSessionId: session.id,
        stripePaymentIntentId: paymentIntentId,
        paidAt: new Date(),
        failureReason: null,
      },
    });
  });
}

async function handleCheckoutSessionFailed(
  session: Stripe.Checkout.Session,
  status: "expired" | "payment_failed",
) {
  const purchaseId =
    session.metadata?.kind === "lead_credit_purchase"
      ? session.metadata.purchaseId
      : undefined;
  const aiPurchaseId =
    session.metadata?.kind === "ai_credit_purchase"
      ? session.metadata.purchaseId
      : undefined;
  const attemptId =
    session.metadata?.kind === "trade_subscription"
      ? session.metadata.checkoutAttemptId
      : undefined;
  if (purchaseId) {
    await prisma.leadCreditPurchase.updateMany({
      where: { id: purchaseId, status: "pending" },
      data: {
        status,
        failureReason: status,
        ...(session.id ? { checkoutSessionId: session.id } : {}),
      },
    });
  }
  if (aiPurchaseId) {
    await prisma.aiCreditPurchase.updateMany({
      where: { id: aiPurchaseId, status: "pending" },
      data: {
        status,
        failureReason: status,
        ...(session.id ? { checkoutSessionId: session.id } : {}),
      },
    });
  }
  if (attemptId) {
    await prisma.contractorTradeCheckoutAttempt.updateMany({
      where: { id: attemptId, status: "pending" },
      data: {
        status: status === "expired" ? "expired" : "failed",
        pendingTradeKey: null,
      },
    });
  }
}

// Handle subscription created
async function handleSubscriptionCreated(subscription: Stripe.Subscription) {
  try {
    if (subscription.metadata?.kind === "trade_subscription") {
      await handleNewTradeSubscriptionCreated(subscription);
      return;
    }
    console.log("Subscription created:", subscription.id);
    
    // Get contractor info from metadata
    const contractorId = subscription.metadata?.contractorId;
    const category = subscription.metadata?.category;
    
    if (!contractorId || !category) {
      console.error("Missing contractor ID or category in subscription metadata");
      return;
    }

    async function handleNewTradeSubscriptionCreated(
      subscription: Stripe.Subscription,
    ) {
      const metadata = subscription.metadata;
      const attemptId = metadata.checkoutAttemptId;
      const contractorId = metadata.contractorId;
      const category = metadata.category;
      const stripePriceId = metadata.stripePriceId;
      if (!attemptId || !contractorId || !category || !stripePriceId) {
        throw new Error("New trade subscription metadata is incomplete.");
      }
      const attempt = await prisma.contractorTradeCheckoutAttempt.findUnique({
        where: { id: attemptId },
      });
      if (
        !attempt ||
        attempt.contractorId !== contractorId ||
        attempt.category !== category ||
        attempt.stripePriceId !== stripePriceId ||
        !["pending", "completed"].includes(attempt.status)
      ) {
        throw new Error("New trade subscription does not match a valid checkout attempt.");
      }

      const [item] = subscription.items.data;
      const subscriptionPrice =
        typeof item?.price === "string"
          ? await stripe.prices.retrieve(item.price)
          : item?.price;
      const subscriptionPriceId = subscriptionPrice?.id;
      const customerId = getStripeObjectId(subscription.customer);
      if (
        subscription.items.data.length !== 1 ||
        subscriptionPriceId !== attempt.stripePriceId ||
        subscriptionPrice?.currency !== attempt.currency ||
        subscriptionPrice?.unit_amount !== attempt.monthlyAmountCents ||
        subscriptionPrice?.recurring?.interval !== "month" ||
        !customerId
      ) {
        throw new Error("New trade subscription does not match its configured Stripe price.");
      }

      const trialStart = subscription.trial_start
        ? new Date(subscription.trial_start * 1000)
        : null;
      const trialEnd = subscription.trial_end
        ? new Date(subscription.trial_end * 1000)
        : null;
      if (attempt.trialDays > 0) {
        if (!trialStart || !trialEnd) {
          throw new Error("New trade subscription is missing its approved trial period.");
        }
        const trialDurationSeconds = Math.round(
          (trialEnd.getTime() - trialStart.getTime()) / 1000,
        );
        if (trialDurationSeconds !== attempt.trialDays * 24 * 60 * 60) {
          throw new Error("New trade subscription trial duration does not match checkout terms.");
        }
      } else if (trialStart || trialEnd) {
        throw new Error("This trade subscription checkout was not eligible for a trial.");
      }
      const { currentPeriodStart, currentPeriodEnd } =
        getSubscriptionBillingPeriod(subscription);

      await prisma.$transaction(async (transaction) => {
        const contractor = await transaction.user.findUnique({
          where: { id: contractorId },
          include: { billing: { select: { stripeCustomerId: true } } },
        });
        if (
          !contractor ||
          contractor.role !== "contractor" ||
          !contractor.isActive ||
          (contractor.stripeCustomerId &&
            contractor.stripeCustomerId !== customerId) ||
          (contractor.billing?.stripeCustomerId &&
            contractor.billing.stripeCustomerId !== customerId) ||
          (!contractor.stripeCustomerId && !contractor.billing?.stripeCustomerId)
        ) {
          throw new Error("New trade subscription customer ownership could not be verified.");
        }

        const subscriptionByStripeId =
          await transaction.contractorSubscription.findFirst({
            where: { stripeSubscriptionId: subscription.id },
          });
        const subscriptionByCategory =
          await transaction.contractorSubscription.findUnique({
            where: {
              contractorId_category: { contractorId, category },
            },
          });
        if (
          subscriptionByCategory &&
          subscriptionByCategory.stripeSubscriptionId !== subscription.id &&
          !(
            subscriptionByCategory.billingModel === "per_trade" &&
            ["canceled", "incomplete_expired"].includes(
              subscriptionByCategory.status,
            )
          )
        ) {
          throw new Error("A different subscription already exists for this trade.");
        }

        const subscriptionData = {
          billingModel: "per_trade",
          status: subscription.status,
          monthlyPrice: attempt.monthlyAmountCents / 100,
          currency: attempt.currency,
          stripeSubscriptionId: subscription.id,
          stripeCustomerId: customerId,
          stripePriceId: attempt.stripePriceId,
          currentPeriodStart,
          currentPeriodEnd,
          nextBillingDate: currentPeriodEnd,
          trialStart,
          trialEnd,
          canClaimLeads: ["active", "trialing"].includes(subscription.status),
          canViewLeads: ["active", "trialing"].includes(subscription.status),
        };
        if (subscriptionByStripeId) {
          await transaction.contractorSubscription.update({
            where: { id: subscriptionByStripeId.id },
            data: subscriptionData,
          });
        } else if (subscriptionByCategory) {
          await transaction.contractorSubscription.update({
            where: { id: subscriptionByCategory.id },
            data: subscriptionData,
          });
        } else {
          await transaction.contractorSubscription.create({
            data: {
              contractorId,
              category,
              ...subscriptionData,
            },
          });
        }

        if (
          attempt.promotionalCredits > 0 &&
          isBillingFeatureEnabled("LEAD_PROMOTIONAL_GRANTS")
        ) {
          await grantLeadCreditsInTransaction(transaction, {
            contractorId,
            bucket: "promotional",
            amount: attempt.promotionalCredits,
            reason: "promotional_grant",
            idempotencyKey: `new_trade_promo:${attempt.id}`,
            referenceId: attempt.id,
          });
        }
        await transaction.contractorTradeCheckoutAttempt.update({
          where: { id: attempt.id },
          data: {
            status: "completed",
            pendingTradeKey: null,
          },
        });
      });
    }

    // Check if subscription record already exists
    const { currentPeriodStart, currentPeriodEnd } = getSubscriptionBillingPeriod(subscription);
    const existingSubscription = await prisma.contractorSubscription.findFirst({
      where: { stripeSubscriptionId: subscription.id }
    });

    if (existingSubscription) {
      // Update existing record
      await prisma.contractorSubscription.update({
        where: { id: existingSubscription.id },
        data: {
          status: subscription.status,
          currentPeriodStart,
          currentPeriodEnd,
          nextBillingDate: currentPeriodEnd
        }
      });
    } else {
      // Create new subscription record
      const categoryMap: Record<string, { name: string; price: number }> = {
        plumbing: { name: 'Plumbing', price: 29.99 },
        electrical: { name: 'Electrical', price: 29.99 },
        general: { name: 'General Contracting', price: 29.99 },
        hvac: { name: 'HVAC', price: 29.99 },
        roofing: { name: 'Roofing', price: 29.99 },
        landscaping: { name: 'Landscaping', price: 29.99 },
        painting: { name: 'Painting', price: 29.99 },
        flooring: { name: 'Flooring', price: 29.99 },
        kitchen: { name: 'Kitchen Remodeling', price: 29.99 },
        bathroom: { name: 'Bathroom Remodeling', price: 29.99 }
      };
      
      const categoryInfo = categoryMap[category] || { name: category, price: 29.99 };

      const now = new Date();
      // Treat all subscriptions as standard paid subscriptions; trials are not used.
      const trialEnd = null;
      const isTrialing = false;

      await prisma.contractorSubscription.create({
        data: {
          contractorId,
          category,
          status: subscription.status,
          monthlyPrice: categoryInfo.price,
          stripeSubscriptionId: subscription.id,
          stripeCustomerId: typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id,
          currentPeriodStart,
          currentPeriodEnd,
          nextBillingDate: currentPeriodEnd,
          trialStart: null,
          trialEnd: trialEnd,
          canClaimLeads: subscription.status === 'active',
          canViewLeads: true
        }
      });

      // Create notification
      await prisma.notification.create({
        data: {
          userId: contractorId,
          type: 'SUBSCRIPTION_CREATED',
          title: 'Subscription Activated!',
          message:
            `Your subscription for ${categoryInfo.name} is now active. You can start claiming leads!`,
          read: false
        }
      });
    }

  } catch (error) {
    console.error("Error handling subscription created:", error);
    throw error;
  }
}

// Handle subscription updated
async function handleSubscriptionUpdated(subscription: Stripe.Subscription) {
  try {
    console.log("[STRIPE WEBHOOK] Subscription updated:", subscription.id);
    
    const { currentPeriodStart, currentPeriodEnd } = getSubscriptionBillingPeriod(subscription);
    const canAccessLeads = ["active", "trialing"].includes(subscription.status);
    await prisma.$transaction(async transaction => {
      await transaction.contractorSubscription.updateMany({
        where: { stripeSubscriptionId: subscription.id },
        data: {
          status: subscription.status,
          currentPeriodStart,
          currentPeriodEnd,
          nextBillingDate: currentPeriodEnd,
          canClaimLeads: canAccessLeads,
          canViewLeads: canAccessLeads,
          cancelAtPeriodEnd: subscription.cancel_at_period_end,
          canceledAt: subscription.canceled_at ? new Date(subscription.canceled_at * 1000) : null
        }
      });

      await transaction.user.updateMany({
        where: { stripeSubscriptionId: subscription.id },
        data: {
          subscriptionStatus: subscription.status,
          subscriptionCurrentPeriodEnd: currentPeriodEnd
        }
      });
    });

    console.log(`[STRIPE WEBHOOK] Updated subscription status to ${subscription.status}`);

  } catch (error) {
    console.error("[STRIPE WEBHOOK] Error handling subscription updated:", error);
    throw error;
  }
}

// Handle subscription deleted
async function handleSubscriptionDeleted(subscription: any) {
  try {
    console.log("Subscription deleted:", subscription.id);
    
    // Update the subscription record in our database
    const cancelledSub = await prisma.contractorSubscription.findFirst({
      where: { stripeSubscriptionId: subscription.id },
      include: { contractor: { select: { id: true, email: true, name: true, displayName: true } } }
    });

    await prisma.contractorSubscription.updateMany({
      where: { stripeSubscriptionId: subscription.id },
      data: {
        status: 'canceled',
        canceledAt: new Date(),
        canClaimLeads: false,
        canViewLeads: false
      }
    });

    if (cancelledSub?.contractor?.email) {
      await sendSubscriptionCancelledEmail({
        contractor: { id: cancelledSub.contractor.id, email: cancelledSub.contractor.email, name: cancelledSub.contractor.displayName ?? cancelledSub.contractor.name },
        category: cancelledSub.category ?? undefined,
        accessUntil: cancelledSub.currentPeriodEnd ?? null,
      }).catch(err => console.error('[EMAIL] sendSubscriptionCancelledEmail error:', err));
    }

  } catch (error) {
    console.error("Error handling subscription deleted:", error);
  }
}

// Handle successful invoice payment
async function handleInvoicePaymentSucceeded(invoice: any) {
  try {
    console.log("Invoice payment succeeded:", invoice.id);
    
    if (invoice.subscription) {
      // Create a transaction record
      const subscription = await prisma.contractorSubscription.findFirst({
        where: { stripeSubscriptionId: invoice.subscription }
      });
      const entitlementRows = await prisma.contractorSubscription.findMany({
        where: { stripeSubscriptionId: invoice.subscription },
        select: { id: true }
      });

      if (subscription) {
        await prisma.transaction.create({
          data: {
            subscriptionId: subscription.id,
            userId: subscription.contractorId,
            type: 'subscription_payment',
            amount: invoice.amount_paid / 100, // Convert from cents
            status: 'completed',
            description: `Monthly subscription payment for ${subscription.category}`,
            category: subscription.category,
            stripeInvoiceId: invoice.id,
            stripeTransactionId: invoice.payment_intent,
            periodStart: new Date(invoice.period_start * 1000),
            periodEnd: new Date(invoice.period_end * 1000)
          }
        });

        // Reset monthly lead count for the new billing period
        await prisma.contractorSubscription.updateMany({
          where: { stripeSubscriptionId: invoice.subscription },
          data: {
            leadsThisMonth: 0,
            status: 'active',
            canClaimLeads: true,
            canViewLeads: true,
            currentPeriodStart: new Date(invoice.period_start * 1000),
            currentPeriodEnd: new Date(invoice.period_end * 1000),
            nextBillingDate: new Date(invoice.period_end * 1000)
          }
        });
        console.log(`[STRIPE WEBHOOK] Renewed ${entitlementRows.length} entitlement rows for subscription ${invoice.subscription}`);

        // AFFILIATE COMMISSION: 20% recurring
        // Find the contractor user via Stripe subscription ID and check for affiliate attribution
        try {
          const contractorUser = await prisma.user.findFirst({
            where: {
              OR: [
                { stripeCustomerId: invoice.customer as string },
                { stripeSubscriptionId: invoice.subscription as string },
              ],
            },
            select: { id: true, referredByAffiliateId: true },
          });

          if (contractorUser?.referredByAffiliateId) {
            const affiliate = await prisma.affiliate.findUnique({
              where: { id: contractorUser.referredByAffiliateId },
            });

            if (affiliate) {
              const rate = affiliate.payoutPercent / 100; // e.g. 20 → 0.20
              const commissionAmount =
                Math.round((invoice.amount_paid / 100) * rate * 100) / 100; // CAD, 2dp

              await prisma.affiliateCommission.upsert({
                where: { stripeInvoiceId: invoice.id as string },
                create: {
                  affiliateId: affiliate.id,
                  userId: contractorUser.id,
                  subscriptionId: subscription?.id ?? null,
                  stripeInvoiceId: invoice.id as string,
                  amount: commissionAmount,
                  rate,
                  period: new Date((invoice.period_start as number) * 1000),
                  status: "pending",
                },
                update: {},  // Already recorded — no-op on retry
              });

              console.log(
                `[Affiliate] Commission $${commissionAmount} CAD queued → ${affiliate.referralCode} (invoice ${invoice.id})`
              );
            }
          }
        } catch (affiliateError) {
          console.error('[Affiliate] Error creating commission record:', affiliateError);
          // Never fail the webhook over affiliate tracking
        }
      }

      // Send renewal receipt email
      if (subscription) {
        const contractorUser = await prisma.user.findUnique({
          where: { id: subscription.contractorId },
          select: { id: true, email: true, name: true, displayName: true, subscriptionPlan: true }
        });
        if (contractorUser?.email) {
          await sendSubscriptionRenewalEmail({
            contractor: { id: contractorUser.id, email: contractorUser.email, name: contractorUser.displayName ?? contractorUser.name },
            tier: contractorUser.subscriptionPlan ?? 'HANDYMAN',
            amountPaid: (invoice.amount_paid as number) / 100,
            nextBillingDate: invoice.period_end ? new Date((invoice.period_end as number) * 1000) : null,
          }).catch(err => console.error('[EMAIL] sendSubscriptionRenewalEmail error:', err));
        }
      }
    }

  } catch (error) {
    console.error("Error handling invoice payment succeeded:", error);
  }
}

// Handle failed invoice payment
async function handleInvoicePaymentFailed(invoice: any) {
  try {
    console.log("Invoice payment failed:", invoice.id);
    
    if (invoice.subscription) {
      const subscription = await prisma.contractorSubscription.findFirst({
        where: { stripeSubscriptionId: invoice.subscription }
      });
      const entitlementRows = await prisma.contractorSubscription.findMany({
        where: { stripeSubscriptionId: invoice.subscription },
        select: { id: true }
      });

      if (subscription) {
        await prisma.transaction.create({
          data: {
            subscriptionId: subscription.id,
            userId: subscription.contractorId,
            type: 'subscription_payment',
            amount: invoice.amount_due / 100, // Convert from cents
            status: 'failed',
            description: `Failed payment for ${subscription.category} subscription`,
            category: subscription.category,
            stripeInvoiceId: invoice.id
          }
        });

        // Update subscription status to past_due
        await prisma.contractorSubscription.updateMany({
          where: { stripeSubscriptionId: invoice.subscription },
          data: { 
            status: 'past_due',
            canClaimLeads: false // Restrict access until payment is resolved
          }
        });
        console.log(`[STRIPE WEBHOOK] Marked ${entitlementRows.length} entitlement rows past_due for subscription ${invoice.subscription}`);

        // Send payment-failed email to contractor
        const contractorUser = await prisma.user.findUnique({
          where: { id: subscription.contractorId },
          select: { id: true, email: true, name: true, displayName: true }
        });
        if (contractorUser?.email) {
          await sendPaymentFailedEmail({
            contractor: { id: contractorUser.id, email: contractorUser.email, name: contractorUser.displayName ?? contractorUser.name },
            category: subscription.category ?? undefined,
            amountDue: (invoice.amount_due as number) / 100,
          }).catch(err => console.error('[EMAIL] sendPaymentFailedEmail error:', err));
        }
      }
    }

  } catch (error) {
    console.error("Error handling invoice payment failed:", error);
  }
}

// Handle trial ending soon
async function handleTrialWillEnd(subscription: any) {
  try {
    console.log("Trial will end:", subscription.id);
    
    // You could send an email notification here
    // For now, just log it
    
  } catch (error) {
    console.error("Error handling trial will end:", error);
  }
}