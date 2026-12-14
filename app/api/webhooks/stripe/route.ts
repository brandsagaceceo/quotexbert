import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { rejectsLiveStripeAcceptanceEvent, stripe } from "@/lib/stripe";
import { prisma } from "@/lib/prisma";
import {
  grantContractorCreditAllowance,
  grantPaidSubscriptionCredits,
  purchaseUniversalCreditBundle,
} from "@/lib/contractor-credits";
import {
  isContractorTrialsEnabled,
  isContractorMonthlyCreditTopUpsDatabaseReady,
  isSubscriptionCreditGrantsEnabled,
  isStripeCreditReversalReviewEnabled,
} from "@/lib/credit-flags";
import { recordStripeCreditReversalReview } from "@/lib/stripe-credit-reversal-review";
import {
  getProposedPlanCategoryIds,
  hasExactProposedTrialDuration,
  PROPOSED_CONTRACTOR_PLANS,
  PROPOSED_TRIAL,
  PROPOSED_UNIVERSAL_CREDIT_PACKAGES,
} from "@/lib/proposed-contractor-plans";
import { resolvePaidSubscriptionCreditGrant } from "@/lib/proposed-subscription-credit-grants";
import {
  getMonthlyCreditTopUpNotificationId,
  isAuthorizedMonthlyTopUpInvoice,
} from "@/lib/contractor-monthly-credit-topups/policy";
import { parseSubscriptionMetadataCategories } from "@/lib/subscription-categories";
import {
  sendSubscriptionCreatedEmail,
  sendSubscriptionCancelledEmail,
  sendPaymentFailedEmail,
  sendSubscriptionRenewalEmail,
} from "@/lib/email";

const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET!;

export async function POST(request: NextRequest) {
  let event: any; // Using any to access Stripe event properties
  try {
    const body = await request.text();
    const signature = request.headers.get("stripe-signature")!;

    try {
      event = stripe.webhooks.constructEvent(
        body,
        signature,
        webhookSecret,
      ) as any;
    } catch (err) {
      console.error("Webhook signature verification failed:", err);
      return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
    }

    if (rejectsLiveStripeAcceptanceEvent(event.livemode)) {
      console.error("Live-mode Stripe event rejected by acceptance-test guard");
      return NextResponse.json(
        { error: "Test-mode events only" },
        { status: 400 },
      );
    }

    await prisma.$executeRaw`
      INSERT INTO stripe_webhook_logs (id, type, "eventId", processed, "createdAt")
      VALUES (gen_random_uuid()::text, ${event.type}, ${event.id}, false, NOW())
      ON CONFLICT ("eventId") DO NOTHING
    `;

    const log = await prisma.stripeWebhookLog.findUniqueOrThrow({
      where: { eventId: event.id },
      select: { type: true, processed: true },
    });
    if (log.type !== event.type) throw new Error("STRIPE_EVENT_TYPE_MISMATCH");
    if (log.processed) return NextResponse.json({ received: true });

    switch (event.type) {
      case "charge.refunded":
      case "charge.failed":
      case "refund.created":
      case "refund.updated":
      case "refund.failed":
      case "charge.dispute.created":
      case "charge.dispute.updated":
      case "charge.dispute.closed":
      case "charge.dispute.funds_withdrawn":
      case "charge.dispute.funds_reinstated":
        if (isStripeCreditReversalReviewEnabled()) {
          await recordStripeCreditReversalReview(event);
          return NextResponse.json({ received: true });
        }
        break;

      case "checkout.session.completed":
        if (event.data.object.metadata?.qxbMonthlyCreditTopUp === "true") {
          await handleMonthlyCreditTopUpCheckoutCompleted(event.data.object);
        } else if (event.data.object.metadata?.qxbCreditPurchase === "true") {
          if (
            event.data.object.mode === "payment" &&
            event.data.object.payment_status === "unpaid"
          ) {
            console.log("Credit purchase awaiting asynchronous payment");
          } else {
            await handleUniversalCreditPurchaseSession(event.data.object);
          }
        } else if (event.data.object.metadata?.qxbProposedPlanId) {
          await handleProposedTrialCheckoutCompleted(event.data.object);
        } else {
          await handleCheckoutSessionCompleted(event.data.object);
        }
        break;

      case "checkout.session.async_payment_succeeded":
        if (event.data.object.metadata?.qxbCreditPurchase === "true") {
          await handleUniversalCreditPurchaseSession(event.data.object);
        }
        break;

      case "checkout.session.async_payment_failed":
        if (event.data.object.metadata?.qxbCreditPurchase === "true") {
          console.error("Asynchronous credit purchase payment failed");
        }
        break;

      case "checkout.session.expired":
        if (event.data.object.metadata?.qxbMonthlyCreditTopUp === "true") {
          await handleMonthlyCreditTopUpCheckoutExpired(event.data.object);
        } else {
          await handleProposedTrialCheckoutExpired(event.data.object);
        }
        break;

      case "customer.subscription.created":
        if (event.data.object.metadata?.qxbMonthlyCreditTopUp === "true") {
          await handleMonthlyCreditTopUpSubscriptionCreated(event.data.object);
        } else if (event.data.object.metadata?.qxbTrialReservationId) {
          await activateProposedTrialFromSubscription(event.data.object);
        } else {
          await handleSubscriptionCreated(event.data.object);
        }
        break;

      case "customer.subscription.updated":
        await handleSubscriptionUpdated(event.data.object);
        break;

      case "customer.subscription.deleted":
        await handleSubscriptionDeleted(event.data.object);
        break;

      case "invoice.payment_succeeded":
        await handleInvoicePaymentSucceeded(event.data.object);
        break;

      case "invoice.payment_failed":
        await handleInvoicePaymentFailed(event.data.object);
        break;

      case "customer.subscription.trial_will_end":
        await handleTrialWillEnd(event.data.object);
        break;

      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    await prisma.stripeWebhookLog.update({
      where: { eventId: event.id },
      data: { processed: true, error: null },
    });

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("Webhook processing error:", error);

    // Log error if we have an event ID
    // Note: Using type assertion because Stripe Event type doesn't expose id property in some versions
    const eventWithId = event as any;
    if (eventWithId?.id) {
      try {
        await prisma.$executeRaw`
          UPDATE stripe_webhook_logs
          SET error = ${(error as Error).message || "Unknown error"}
          WHERE "eventId" = ${eventWithId.id} AND processed = false
        `;
      } catch (logError) {
        console.error("Failed to log webhook error:", logError);
      }
    }

    return NextResponse.json(
      { error: "Webhook processing failed" },
      { status: 500 },
    );
  }
}

async function handleProposedTrialCheckoutCompleted(session: any) {
  if (
    session.mode !== "subscription" ||
    !["paid", "no_payment_required"].includes(session.payment_status) ||
    !session.subscription
  ) {
    throw new Error("PROPOSED_TRIAL_CHECKOUT_INVALID");
  }

  const reservationId = session.metadata?.qxbTrialReservationId;
  const subscriptionId =
    typeof session.subscription === "string"
      ? session.subscription
      : session.subscription.id;
  if (!reservationId || !subscriptionId) {
    throw new Error("PROPOSED_TRIAL_CHECKOUT_METADATA_INVALID");
  }

  const updated = await prisma.contractorIntroductoryTrial.updateMany({
    where: {
      id: reservationId,
      contractorId: session.metadata?.contractorId,
      proposedPlanId: session.metadata?.qxbProposedPlanId,
      status: "pending",
      OR: [
        { stripeCheckoutSessionId: null },
        { stripeCheckoutSessionId: session.id },
      ],
    },
    data: { stripeCheckoutSessionId: session.id },
  });
  if (updated.count === 1) return;

  const trial = await prisma.contractorIntroductoryTrial.findUnique({
    where: { id: reservationId },
    select: {
      status: true,
      stripeCheckoutSessionId: true,
      stripeSubscriptionId: true,
    },
  });
  if (
    trial?.status !== "trialing" ||
    trial.stripeCheckoutSessionId !== session.id ||
    trial.stripeSubscriptionId !== subscriptionId
  ) {
    throw new Error("PROPOSED_TRIAL_RESERVATION_MISMATCH");
  }
}

async function handleProposedTrialCheckoutExpired(session: any) {
  const reservationId = session.metadata?.qxbTrialReservationId;
  if (!reservationId) return;

  await prisma.contractorIntroductoryTrial.updateMany({
    where: {
      id: reservationId,
      stripeCheckoutSessionId: session.id,
      status: "pending",
    },
    data: { status: "available", stripeCheckoutSessionId: null },
  });
}

async function activateProposedTrialFromSubscription(subscription: any) {
  if (!isContractorTrialsEnabled()) {
    throw new Error("CONTRACTOR_TRIALS_DISABLED");
  }

  const reservationId = subscription.metadata?.qxbTrialReservationId;
  const contractorId = subscription.metadata?.contractorId;
  const planId = subscription.metadata?.qxbProposedPlanId;
  const plan = PROPOSED_CONTRACTOR_PLANS.find(
    (candidate) => candidate.id === planId,
  );
  const trialStartSeconds = subscription.trial_start;
  const trialEndSeconds = subscription.trial_end;
  const categories = plan ? getProposedPlanCategoryIds(plan.id) : [];
  const hasExpectedPrice = plan
    ? subscription.items?.data?.some(
        (item: any) =>
          item.price?.currency === "cad" &&
          item.price?.unit_amount === plan.monthlyPriceCad * 100 &&
          item.price?.recurring?.interval === "month",
      )
    : false;
  if (
    subscription.status !== "trialing" ||
    !reservationId ||
    !contractorId ||
    !plan ||
    !hasExpectedPrice ||
    categories.length === 0 ||
    typeof trialStartSeconds !== "number" ||
    typeof trialEndSeconds !== "number" ||
    !hasExactProposedTrialDuration(trialStartSeconds, trialEndSeconds)
  ) {
    throw new Error("PROPOSED_TRIAL_SUBSCRIPTION_INVALID");
  }

  const trialStart = new Date(trialStartSeconds * 1000);
  const trialEnd = new Date(trialEndSeconds * 1000);
  const stripeCustomerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer?.id;
  if (!stripeCustomerId) {
    throw new Error("PROPOSED_TRIAL_CUSTOMER_REQUIRED");
  }

  await prisma.$transaction(
    async (tx) => {
      const trial = await tx.contractorIntroductoryTrial.findUnique({
        where: { id: reservationId },
      });
      if (
        trial?.status === "trialing" &&
        trial.stripeSubscriptionId === subscription.id
      ) {
        return;
      }
      if (
        !trial ||
        trial.contractorId !== contractorId ||
        trial.proposedPlanId !== plan.id ||
        trial.status !== "pending"
      ) {
        throw new Error("PROPOSED_TRIAL_RESERVATION_MISMATCH");
      }

      const contractor = await tx.user.findUnique({
        where: { id: contractorId },
        include: { billing: true },
      });
      const linkedCustomerIds = [
        contractor?.stripeCustomerId,
        contractor?.billing?.stripeCustomerId,
      ].filter((value): value is string => Boolean(value));
      if (
        !contractor ||
        contractor.role !== "contractor" ||
        !contractor.isActive ||
        contractor.stripeSubscriptionId ||
        contractor.subscriptionPlan ||
        contractor.subscriptionStatus ||
        new Set(linkedCustomerIds).size !== 1 ||
        !linkedCustomerIds.includes(stripeCustomerId)
      ) {
        throw new Error("PROPOSED_TRIAL_CONTRACTOR_INVALID");
      }

      const existingSubscription = await tx.contractorSubscription.findFirst({
        where: { contractorId },
        select: { id: true },
      });
      if (existingSubscription) {
        throw new Error("PROPOSED_TRIAL_EXISTING_SUBSCRIPTION");
      }

      const reservationUpdate = await tx.contractorIntroductoryTrial.updateMany(
        {
          where: {
            id: trial.id,
            contractorId,
            proposedPlanId: plan.id,
            status: "pending",
          },
          data: {
            status: "trialing",
            stripeSubscriptionId: subscription.id,
            trialStart,
            trialEnd,
          },
        },
      );
      if (reservationUpdate.count !== 1) {
        throw new Error("PROPOSED_TRIAL_RESERVATION_CHANGED");
      }

      const monthlyPriceTotalCents = plan.monthlyPriceCad * 100;
      const baseCategoryPriceCents = Math.floor(
        monthlyPriceTotalCents / categories.length,
      );
      const extraCategoryPriceCents =
        monthlyPriceTotalCents % categories.length;
      const categoryRows = categories.map((category, index) => ({
        contractorId,
        category,
        status: "trialing",
        monthlyPrice:
          (baseCategoryPriceCents + (index < extraCategoryPriceCents ? 1 : 0)) /
          100,
        currency: "cad",
        stripeSubscriptionId: subscription.id,
        stripeCustomerId,
        currentPeriodStart: trialStart,
        currentPeriodEnd: trialEnd,
        nextBillingDate: trialEnd,
        trialStart,
        trialEnd,
        canClaimLeads: true,
        canViewLeads: true,
      }));
      await tx.contractorSubscription.createMany({ data: categoryRows });

      const selectedCategories: string[] = (() => {
        try {
          const parsed = JSON.parse(contractor.selectedCategories || "[]");
          return Array.isArray(parsed)
            ? parsed.filter(
                (category): category is string => typeof category === "string",
              )
            : [];
        } catch {
          return [];
        }
      })();
      await tx.user.update({
        where: { id: contractorId },
        data: {
          stripeCustomerId,
          stripeSubscriptionId: subscription.id,
          subscriptionStatus: "trialing",
          subscriptionInterval: "month",
          subscriptionCurrentPeriodStart: trialStart,
          subscriptionCurrentPeriodEnd: trialEnd,
          selectedCategories: JSON.stringify(
            Array.from(new Set([...selectedCategories, ...categories])),
          ),
        },
      });

      await grantContractorCreditAllowance(
        {
          contractorId,
          planId: plan.id,
          grantId: `introductory-trial:${trial.id}`,
          source: "trial",
          leadCredits: PROPOSED_TRIAL.leadCredits,
          aiCredits: PROPOSED_TRIAL.aiCredits,
          periodEnd: trialEnd,
        },
        tx,
      );

      await tx.notification.create({
        data: {
          userId: contractorId,
          type: "SUBSCRIPTION_CREATED",
          title: "Your seven-day introductory trial has started",
          message:
            `Your ${plan.name} trial ends ${trialEnd.toLocaleDateString("en-CA")}. ` +
            `Unless canceled before then, it renews at $${plan.monthlyPriceCad} CAD/month. ` +
            `${PROPOSED_TRIAL.leadCredits.toLocaleString("en-CA")} trial lead credits and ` +
            `${PROPOSED_TRIAL.aiCredits.toLocaleString("en-CA")} trial AI credits were added. ` +
            "Monthly plan allowances are added after the first successful paid invoice.",
          read: false,
        },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

async function handleUniversalCreditPurchaseSession(session: any) {
  if (
    session.mode !== "payment" ||
    session.payment_status !== "paid" ||
    session.currency?.toLowerCase() !== "cad"
  ) {
    throw new Error("UNIVERSAL_CREDIT_CHECKOUT_NOT_PAID");
  }

  const priceCad = Number(session.metadata?.priceCad);
  const totalCredits = Number(session.metadata?.totalCredits);
  const leadCredits = Number(session.metadata?.leadCredits);
  const aiCredits = Number(session.metadata?.aiCredits);
  const creditPackage = PROPOSED_UNIVERSAL_CREDIT_PACKAGES.find(
    (candidate) =>
      candidate.priceCad === priceCad && candidate.credits === totalCredits,
  );
  const contractorId = session.metadata?.contractorId;
  if (
    !creditPackage ||
    !contractorId ||
    !Number.isSafeInteger(session.amount_total) ||
    session.amount_total !== creditPackage.priceCad * 100
  ) {
    throw new Error("UNIVERSAL_CREDIT_CHECKOUT_METADATA_INVALID");
  }

  const contractor = await prisma.user.findUnique({
    where: { id: contractorId },
    include: { billing: true },
  });
  const customerId =
    typeof session.customer === "string"
      ? session.customer
      : session.customer?.id;
  const linkedCustomerIds = [
    contractor?.stripeCustomerId,
    contractor?.billing?.stripeCustomerId,
  ].filter((value): value is string => Boolean(value));
  if (
    !contractor ||
    contractor.role !== "contractor" ||
    !contractor.isActive ||
    !customerId ||
    new Set(linkedCustomerIds).size !== 1 ||
    linkedCustomerIds.length === 0 ||
    !linkedCustomerIds.includes(customerId)
  ) {
    throw new Error("UNIVERSAL_CREDIT_CHECKOUT_OWNER_INVALID");
  }

  const paymentIntentId = getStripeId(session.payment_intent);
  await purchaseUniversalCreditBundle({
    contractorId,
    purchaseId: session.id,
    totalCredits,
    leadCredits,
    aiCredits,
    metadata: {
      ...(paymentIntentId ? { paymentIntentId } : {}),
    },
  });
}

function getStripeId(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value) {
    const id = value.id;
    return typeof id === "string" ? id : null;
  }
  return null;
}

function getInvoiceSubscriptionId(invoice: {
  subscription?: unknown;
  parent?: { subscription_details?: { subscription?: unknown } | null } | null;
}): string | null {
  return (
    getStripeId(invoice.subscription) ??
    getStripeId(invoice.parent?.subscription_details?.subscription)
  );
}

function getInvoicePaymentIntentId(invoice: {
  payment_intent?: unknown;
  payments?: {
    has_more?: boolean;
    data?: Array<{ payment?: { type?: string; payment_intent?: unknown } }>;
  } | null;
}): string | null {
  const legacy = getStripeId(invoice.payment_intent);
  if (legacy) return legacy;
  if (invoice.payments?.has_more || invoice.payments?.data?.length !== 1) {
    return null;
  }
  const payment = invoice.payments.data[0]?.payment;
  return payment?.type === "payment_intent"
    ? getStripeId(payment.payment_intent)
    : null;
}

function getStripeSubscriptionPeriodEnd(subscription: any): Date | null {
  const timestamp =
    subscription?.current_period_end ??
    subscription?.items?.data?.[0]?.current_period_end;
  return typeof timestamp === "number" && Number.isSafeInteger(timestamp)
    ? new Date(timestamp * 1000)
    : null;
}

function getStripeSubscriptionPeriodStart(subscription: any): Date | null {
  const timestamp =
    subscription?.current_period_start ??
    subscription?.items?.data?.[0]?.current_period_start;
  return typeof timestamp === "number" && Number.isSafeInteger(timestamp)
    ? new Date(timestamp * 1000)
    : null;
}

function isValidTopUpSubscription(
  subscription: any,
  topUp: {
    id: string;
    contractorId: string;
    priceCad: number;
    totalCredits: number;
    leadCredits: number;
    aiCredits: number;
  },
): boolean {
  const items = subscription.items?.data;
  const item = Array.isArray(items) && items.length === 1 ? items[0] : null;
  return Boolean(
    subscription.metadata?.qxbMonthlyCreditTopUp === "true" &&
      subscription.metadata?.topUpId === topUp.id &&
      subscription.metadata?.contractorId === topUp.contractorId &&
      Number(subscription.metadata?.priceCad) === topUp.priceCad &&
      Number(subscription.metadata?.totalCredits) === topUp.totalCredits &&
      Number(subscription.metadata?.leadCredits) === topUp.leadCredits &&
      Number(subscription.metadata?.aiCredits) === topUp.aiCredits &&
      item?.quantity === 1 &&
      item.price?.unit_amount === topUp.priceCad * 100 &&
      item.price?.currency?.toLowerCase() === "cad" &&
      item.price?.recurring?.interval === "month",
  );
}

async function handleMonthlyCreditTopUpCheckoutCompleted(session: any) {
  const topUpId = session.metadata?.topUpId;
  const contractorId = session.metadata?.contractorId;
  const stripeSubscriptionId = getStripeId(session.subscription);
  const customerId = getStripeId(session.customer);
  if (
    session.mode !== "subscription" ||
    session.status !== "complete" ||
    session.payment_status !== "paid" ||
    !topUpId ||
    !contractorId ||
    !stripeSubscriptionId ||
    !customerId
  ) {
    throw new Error("MONTHLY_TOP_UP_CHECKOUT_NOT_PAID_OR_INVALID");
  }

  const topUp = await prisma.contractorMonthlyCreditTopUp.findUnique({
    where: { id: topUpId },
  });
  if (
    !topUp ||
    topUp.contractorId !== contractorId ||
    topUp.consentAt > new Date()
  ) {
    throw new Error("MONTHLY_TOP_UP_CONSENT_OR_RECORD_INVALID");
  }
  if (topUp.status === "canceled" || topUp.status === "checkout_failed") return;
  if (
    topUp.status !== "pending" &&
    topUp.stripeSubscriptionId !== stripeSubscriptionId
  ) {
    throw new Error("MONTHLY_TOP_UP_CONSENT_OR_RECORD_INVALID");
  }

  const contractor = await prisma.user.findUnique({
    where: { id: contractorId },
    include: { billing: true },
  });
  if (
    !contractor ||
    contractor.role !== "contractor" ||
    !contractor.isActive ||
    ![
      contractor.stripeCustomerId,
      contractor.billing?.stripeCustomerId,
    ].includes(customerId)
  ) {
    throw new Error("MONTHLY_TOP_UP_CUSTOMER_INVALID");
  }

  const subscription =
    await stripe.subscriptions.retrieve(stripeSubscriptionId);
  if (
    getStripeId(subscription.customer) !== customerId ||
    !isValidTopUpSubscription(subscription, topUp) ||
    !["active", "past_due"].includes(subscription.status)
  ) {
    throw new Error("MONTHLY_TOP_UP_SUBSCRIPTION_INVALID");
  }
  const billingPeriodEnd = getStripeSubscriptionPeriodEnd(subscription);

  const updated = await prisma.contractorMonthlyCreditTopUp.updateMany({
    where: {
      id: topUp.id,
      status: { notIn: ["canceled", "checkout_failed"] },
    },
    data: {
      stripeCheckoutSessionId: session.id,
      stripeSubscriptionId,
      status: subscription.status,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      billingPeriodEnd,
    },
  });
  if (updated.count !== 1) {
    const current = await prisma.contractorMonthlyCreditTopUp.findUnique({
      where: { id: topUp.id },
      select: { status: true },
    });
    if (
      current?.status !== "canceled" &&
      current?.status !== "checkout_failed"
    ) {
      throw new Error("MONTHLY_TOP_UP_RECORD_NOT_ACTIVE");
    }
  }
}

async function handleMonthlyCreditTopUpSubscriptionCreated(subscription: any) {
  const topUpId = subscription.metadata?.topUpId;
  if (!topUpId) throw new Error("MONTHLY_TOP_UP_ID_REQUIRED");
  const topUp = await prisma.contractorMonthlyCreditTopUp.findUnique({
    where: { id: topUpId },
  });
  if (!topUp || !isValidTopUpSubscription(subscription, topUp)) {
    throw new Error("MONTHLY_TOP_UP_SUBSCRIPTION_INVALID");
  }
  if (topUp.status === "canceled" || topUp.status === "checkout_failed") {
    if (subscription.status !== "canceled") {
      await stripe.subscriptions.cancel(subscription.id);
    }
    return;
  }
  const contractor = await prisma.user.findUnique({
    where: { id: topUp.contractorId },
    include: { billing: true },
  });
  const customerId = getStripeId(subscription.customer);
  if (
    !contractor ||
    !customerId ||
    ![
      contractor.stripeCustomerId,
      contractor.billing?.stripeCustomerId,
    ].includes(customerId)
  ) {
    throw new Error("MONTHLY_TOP_UP_CUSTOMER_INVALID");
  }
  const billingPeriodEnd = getStripeSubscriptionPeriodEnd(subscription);
  await prisma.contractorMonthlyCreditTopUp.updateMany({
    where: {
      id: topUp.id,
      status: { notIn: ["canceled", "checkout_failed"] },
    },
    data: {
      stripeSubscriptionId: subscription.id,
      status: subscription.status,
      cancelAtPeriodEnd: subscription.cancel_at_period_end === true,
      billingPeriodEnd,
    },
  });
}

async function handleMonthlyCreditTopUpCheckoutExpired(session: any) {
  const topUpId = session.metadata?.topUpId;
  if (!topUpId) throw new Error("MONTHLY_TOP_UP_ID_REQUIRED");
  const topUp = await prisma.contractorMonthlyCreditTopUp.findUnique({
    where: { id: topUpId },
  });
  if (!topUp) throw new Error("MONTHLY_TOP_UP_RECORD_NOT_FOUND");
  if (
    topUp.stripeCheckoutSessionId &&
    topUp.stripeCheckoutSessionId !== session.id
  ) {
    throw new Error("MONTHLY_TOP_UP_CHECKOUT_SESSION_MISMATCH");
  }

  if (topUp.status === "pending") {
    await prisma.contractorMonthlyCreditTopUp.updateMany({
      where: { id: topUp.id, status: "pending" },
      data: { status: "checkout_failed" },
    });
    return;
  }

  if (topUp.status === "incomplete" && topUp.stripeSubscriptionId) {
    const subscription = await stripe.subscriptions.retrieve(
      topUp.stripeSubscriptionId,
    );
    if (subscription.status !== "canceled") {
      await stripe.subscriptions.cancel(topUp.stripeSubscriptionId);
    }
    await prisma.contractorMonthlyCreditTopUp.updateMany({
      where: {
        id: topUp.id,
        status: { notIn: ["canceled", "checkout_failed"] },
      },
      data: { status: "canceled", cancelAtPeriodEnd: false },
    });
  }
}

async function resolveMonthlyCreditTopUpForInvoice(invoice: any) {
  const subscriptionId = getInvoiceSubscriptionId(invoice);
  const customerId = getStripeId(invoice.customer);
  if (!subscriptionId || !customerId) return null;

  if (!isContractorMonthlyCreditTopUpsDatabaseReady()) {
    const metadata =
      invoice.parent?.subscription_details?.metadata ??
      invoice.subscription_details?.metadata;
    if (metadata?.qxbMonthlyCreditTopUp === "true") {
      throw new Error("MONTHLY_TOP_UP_DATABASE_NOT_READY");
    }
    const legacySubscription = await prisma.contractorSubscription.findFirst({
      where: {
        stripeSubscriptionId: subscriptionId,
        stripeCustomerId: customerId,
      },
      select: { id: true },
    });
    const legacyUser = legacySubscription
      ? null
      : await prisma.user.findFirst({
          where: {
            stripeSubscriptionId: subscriptionId,
            stripeCustomerId: customerId,
          },
          select: { id: true },
        });
    if (legacySubscription || legacyUser) return null;
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    if (subscription.metadata?.qxbMonthlyCreditTopUp === "true") {
      throw new Error("MONTHLY_TOP_UP_DATABASE_NOT_READY");
    }
    return null;
  }

  let topUp = await prisma.contractorMonthlyCreditTopUp.findUnique({
    where: { stripeSubscriptionId: subscriptionId },
  });
  let subscription: any | null = null;
  if (!topUp) {
    const contractor = await prisma.user.findFirst({
      where: {
        role: "contractor",
        OR: [
          { stripeCustomerId: customerId },
          { billing: { is: { stripeCustomerId: customerId } } },
        ],
      },
      select: {
        id: true,
        stripeCustomerId: true,
        billing: { select: { stripeCustomerId: true } },
      },
    });
    if (!contractor) return null;
    topUp = await prisma.contractorMonthlyCreditTopUp.findFirst({
      where: {
        contractorId: contractor.id,
        status: "pending",
      },
      orderBy: { createdAt: "desc" },
    });
    if (!topUp) return null;

    subscription = await stripe.subscriptions.retrieve(subscriptionId);
    if (
      getStripeId(subscription.customer) !== customerId ||
      !isValidTopUpSubscription(subscription, topUp)
    ) {
      return null;
    }
    await prisma.contractorMonthlyCreditTopUp.updateMany({
      where: {
        id: topUp.id,
        status: { notIn: ["canceled", "checkout_failed"] },
      },
      data: {
        stripeSubscriptionId: subscriptionId,
        status: subscription.status,
        cancelAtPeriodEnd: subscription.cancel_at_period_end,
        billingPeriodEnd: getStripeSubscriptionPeriodEnd(subscription),
      },
    });
  } else {
    subscription = await stripe.subscriptions.retrieve(subscriptionId);
    if (
      getStripeId(subscription.customer) !== customerId ||
      !isValidTopUpSubscription(subscription, topUp)
    ) {
      throw new Error("MONTHLY_TOP_UP_SUBSCRIPTION_METADATA_INVALID");
    }
  }
  return { topUp, subscription, subscriptionId };
}

async function handleMonthlyCreditTopUpInvoicePaid(invoice: any) {
  const resolved = await resolveMonthlyCreditTopUpForInvoice(invoice);
  if (!resolved) return;
  const { topUp, subscription, subscriptionId } = resolved;
  if (
    !isAuthorizedMonthlyTopUpInvoice({
      currency: invoice.currency,
      amountPaid: invoice.amount_paid,
      subtotal: invoice.subtotal,
      priceCad: topUp.priceCad,
      billingReason: invoice.billing_reason,
      paid: invoice.status === "paid" || invoice.paid === true,
    })
  ) {
    throw new Error("MONTHLY_TOP_UP_INVOICE_NOT_AUTHORIZED");
  }

  const contractor = await prisma.user.findUnique({
    where: { id: topUp.contractorId },
    select: {
      role: true,
      isActive: true,
      stripeCustomerId: true,
      notifyMessageInApp: true,
    },
  });
  if (
    !contractor ||
    contractor.role !== "contractor" ||
    !contractor.isActive ||
    contractor.stripeCustomerId !== getStripeId(invoice.customer)
  ) {
    throw new Error("MONTHLY_TOP_UP_INVOICE_OWNER_INVALID");
  }

  const paymentIntentId = getInvoicePaymentIntentId(invoice);
  await purchaseUniversalCreditBundle({
    contractorId: topUp.contractorId,
    purchaseId: invoice.id,
    totalCredits: topUp.totalCredits,
    leadCredits: topUp.leadCredits,
    aiCredits: topUp.aiCredits,
    note: `Monthly automatic top-up ($${topUp.priceCad} CAD) — invoice ${invoice.id}`,
    metadata: {
      topUpId: topUp.id,
      invoiceId: invoice.id,
      subscriptionId,
      billingReason: invoice.billing_reason ?? "unknown",
      ...(paymentIntentId ? { paymentIntentId } : {}),
      ...(isStripeInvoiceUrl(invoice.hosted_invoice_url)
        ? { receiptUrl: invoice.hosted_invoice_url }
        : {}),
    },
  });

  await prisma.contractorMonthlyCreditTopUp.updateMany({
    where: {
      id: topUp.id,
      status: { notIn: ["canceled", "checkout_failed"] },
    },
    data: {
      latestInvoiceId: invoice.id,
      status: subscription.status,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      billingPeriodEnd: getStripeSubscriptionPeriodEnd(subscription),
      lastPaymentFailedAt: null,
    },
  });
  if (contractor?.notifyMessageInApp !== false) {
    await prisma.notification.createMany({
      skipDuplicates: true,
      data: [
        {
          id: getMonthlyCreditTopUpNotificationId("success", invoice.id),
          userId: topUp.contractorId,
          type: "MONTHLY_CREDIT_TOP_UP_SUCCESS",
          title: "Monthly credit top-up successful",
          message: `${topUp.totalCredits.toLocaleString("en-CA")} universal credits were added to your account after a successful $${topUp.priceCad} CAD payment.`,
          payload: {
            actionUrl: "/contractor/subscriptions",
            topUpId: topUp.id,
            invoiceId: invoice.id,
            totalCredits: topUp.totalCredits,
          },
          relatedId: topUp.id,
          relatedType: "monthly_credit_top_up",
        },
      ],
    });
  }
}

function isStripeInvoiceUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.hostname === "stripe.com" || url.hostname.endsWith(".stripe.com"))
    );
  } catch {
    return false;
  }
}

async function handleMonthlyCreditTopUpInvoiceFailed(invoice: any) {
  const resolved = await resolveMonthlyCreditTopUpForInvoice(invoice);
  if (!resolved) return;
  if (typeof invoice.id !== "string" || !invoice.id) {
    throw new Error("MONTHLY_TOP_UP_INVOICE_ID_REQUIRED");
  }
  const now = new Date();
  const updated = await prisma.contractorMonthlyCreditTopUp.updateMany({
    where: {
      id: resolved.topUp.id,
      status: { notIn: ["canceled", "checkout_failed"] },
      OR: [{ latestInvoiceId: null }, { latestInvoiceId: { not: invoice.id } }],
    },
    data: {
      status: "past_due",
      lastPaymentFailedAt: now,
    },
  });
  if (updated.count === 0) return;
  const contractor = await prisma.user.findUnique({
    where: { id: resolved.topUp.contractorId },
    select: { notifyMessageInApp: true },
  });
  if (contractor?.notifyMessageInApp !== false) {
    await prisma.notification.createMany({
      skipDuplicates: true,
      data: [
        {
          id: getMonthlyCreditTopUpNotificationId("payment-failed", invoice.id),
          userId: resolved.topUp.contractorId,
          type: "MONTHLY_CREDIT_TOP_UP_PAYMENT_FAILED",
          title: "Monthly credit top-up payment failed",
          message:
            "Your recurring credit top-up payment failed. No credits were added. Update or verify your payment method.",
          payload: {
            actionUrl: "/contractor/subscriptions",
            topUpId: resolved.topUp.id,
            invoiceId: invoice.id,
          },
          relatedId: resolved.topUp.id,
          relatedType: "monthly_credit_top_up",
        },
      ],
    });
  }
}

async function updateMonthlyCreditTopUpSubscription(subscription: any) {
  if (!shouldHandleMonthlyCreditTopUpSubscription(subscription)) return;
  const periodEnd = getStripeSubscriptionPeriodEnd(subscription);
  await prisma.contractorMonthlyCreditTopUp.updateMany({
    where: {
      stripeSubscriptionId: subscription.id,
      status: { notIn: ["canceled", "checkout_failed"] },
    },
    data: {
      status: subscription.cancel_at_period_end
        ? "cancel_at_period_end"
        : subscription.status,
      cancelAtPeriodEnd: subscription.cancel_at_period_end === true,
      billingPeriodEnd: periodEnd,
    },
  });
}

function shouldHandleMonthlyCreditTopUpSubscription(
  subscription: any,
): boolean {
  if (isContractorMonthlyCreditTopUpsDatabaseReady()) return true;
  if (subscription.metadata?.qxbMonthlyCreditTopUp === "true") {
    throw new Error("MONTHLY_TOP_UP_DATABASE_NOT_READY");
  }
  return false;
}

// Handle checkout session completed (new tier-based subscriptions)
async function handleCheckoutSessionCompleted(session: any) {
  try {
    console.log("[STRIPE WEBHOOK] Checkout session completed:", session.id);

    const contractorId = session.metadata?.contractorId;
    const tier = session.metadata?.tier;
    const categoryCount = parseInt(session.metadata?.categoryCount || "0");

    if (!contractorId || !tier) {
      console.error(
        "[STRIPE WEBHOOK] Missing contractor ID or tier in checkout session metadata",
      );
      return;
    }

    // Map tier to pricing (lowercase from Stripe metadata)
    const tierPricing: Record<
      string,
      { name: string; price: number; normalizedTier: string }
    > = {
      handyman: { name: "Handyman", price: 49, normalizedTier: "HANDYMAN" },
      renovation: {
        name: "Renovation Xbert",
        price: 99,
        normalizedTier: "RENOVATION",
      },
      general: {
        name: "General Contractor",
        price: 149,
        normalizedTier: "GENERAL",
      },
    };

    const tierInfo = tierPricing[tier.toLowerCase()];

    if (!tierInfo) {
      console.error(`[STRIPE WEBHOOK] Unknown tier: ${tier}`);
      return;
    }

    // Get subscription details if available
    let currentPeriodEnd = null;
    if (session.subscription) {
      try {
        const { stripe } = await import("@/lib/stripe");
        const subscriptionDetails = await stripe.subscriptions.retrieve(
          session.subscription as string,
        );
        currentPeriodEnd = getStripeSubscriptionPeriodEnd(subscriptionDetails);
        if (currentPeriodEnd) {
          console.log(
            `[STRIPE WEBHOOK] Retrieved subscription period end: ${currentPeriodEnd}`,
          );
        }
      } catch (subError) {
        console.error(
          "[STRIPE WEBHOOK] Failed to retrieve subscription details:",
          subError,
        );
      }
    }

    // Update user record with subscription entitlements
    await prisma.user.update({
      where: { id: contractorId },
      data: {
        stripeCustomerId: session.customer as string,
        stripeSubscriptionId: session.subscription as string,
        subscriptionPlan: tierInfo.normalizedTier, // Store normalized uppercase tier
        subscriptionStatus: "active",
        subscriptionInterval: "month",
        subscriptionCurrentPeriodEnd: currentPeriodEnd,
      },
    });

    console.log(
      `[STRIPE WEBHOOK] Updated user ${contractorId} with tier ${tierInfo.normalizedTier} (status: active)`,
    );

    // Activate selected categories from metadata
    const selectedCategoriesRaw = session.metadata?.selectedCategories;
    const selectedCategories = parseSubscriptionMetadataCategories(
      selectedCategoriesRaw,
    );
    if (selectedCategories.length > 0) {
      try {
        const now = new Date();
        const periodEnd =
          currentPeriodEnd ||
          new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

        for (const category of selectedCategories) {
          await prisma.contractorSubscription.upsert({
            where: {
              contractorId_category: { contractorId, category },
            },
            create: {
              contractorId,
              category,
              status: "active",
              monthlyPrice: 0,
              stripeSubscriptionId: session.subscription as string | null,
              stripeCustomerId: session.customer as string | null,
              currentPeriodStart: now,
              currentPeriodEnd: periodEnd,
              canClaimLeads: true,
              canViewLeads: true,
            },
            update: {
              status: "active",
              stripeSubscriptionId: session.subscription as string | null,
              stripeCustomerId: session.customer as string | null,
              currentPeriodStart: now,
              currentPeriodEnd: periodEnd,
              canClaimLeads: true,
              canViewLeads: true,
            },
          });
        }

        // Update user's selectedCategories
        const existingUser = await prisma.user.findUnique({
          where: { id: contractorId },
          select: { selectedCategories: true },
        });
        const existing: string[] = (() => {
          try {
            return JSON.parse(existingUser?.selectedCategories || "[]");
          } catch {
            return [];
          }
        })();
        const merged = Array.from(
          new Set([...existing, ...selectedCategories]),
        );
        await prisma.user.update({
          where: { id: contractorId },
          data: { selectedCategories: JSON.stringify(merged) },
        });

        console.log(
          `[STRIPE WEBHOOK] Activated categories for contractor ${contractorId}: ` +
            `subscription=${session.subscription || "none"}, count=${selectedCategories.length}, categories=${selectedCategories.join(",")}`,
        );
      } catch (catError) {
        console.error(
          "[STRIPE WEBHOOK] Error activating categories:",
          catError,
        );
        throw catError;
      }
    } else if (selectedCategoriesRaw) {
      console.warn(
        `[STRIPE WEBHOOK] No valid categories parsed for contractor ${contractorId}: ` +
          `subscription=${session.subscription || "none"}`,
      );
    }

    // Create notification — discloses the founding-offer renewal price when applicable
    // so there's a clear, permanent in-app record of what was promised (in addition to
    // the audit fields already stored on the Stripe Checkout Session's metadata).
    const foundingOfferApplied =
      session.metadata?.foundingOfferApplied === "true";
    const regularPriceDisplay = tierInfo.price.toFixed(2);
    const notificationMessage = foundingOfferApplied
      ? `Your ${tierInfo.name} subscription is now active! First month billed at $0.99 (Founding Contractor Offer) — renews at $${regularPriceDisplay}/month starting next billing cycle. You can now select up to ${categoryCount} categories to receive leads from.`
      : `Your ${tierInfo.name} subscription is now active! You can now select up to ${categoryCount} categories to receive leads from.`;

    await prisma.notification.create({
      data: {
        userId: contractorId,
        type: "SUBSCRIPTION_CREATED",
        title: "Subscription Activated! 🎉",
        message: notificationMessage,
        read: false,
      },
    });

    console.log(
      `[STRIPE WEBHOOK] Successfully activated ${tierInfo.normalizedTier} subscription for contractor ${contractorId}${foundingOfferApplied ? " (founding offer: first month $0.99)" : ""}`,
    );

    // Send subscription confirmation email
    const contractorEmailUser = await prisma.user.findUnique({
      where: { id: contractorId },
      select: {
        id: true,
        email: true,
        name: true,
        displayName: true,
        selectedCategories: true,
        subscriptionCurrentPeriodEnd: true,
      },
    });
    if (contractorEmailUser?.email) {
      let activatedCategories: string[] = [];
      try {
        activatedCategories = JSON.parse(
          contractorEmailUser.selectedCategories || "[]",
        );
      } catch {}
      await sendSubscriptionCreatedEmail({
        contractor: {
          id: contractorEmailUser.id,
          email: contractorEmailUser.email,
          name: contractorEmailUser.displayName ?? contractorEmailUser.name,
        },
        tier: tierInfo.normalizedTier,
        categories: activatedCategories,
        nextBillingDate: contractorEmailUser.subscriptionCurrentPeriodEnd,
      }).catch((err) =>
        console.error("[EMAIL] sendSubscriptionCreatedEmail error:", err),
      );
    }
  } catch (error) {
    console.error(
      "[STRIPE WEBHOOK] Error handling checkout session completed:",
      error,
    );
    throw error;
  }
}

// Handle subscription created
async function handleSubscriptionCreated(subscription: any) {
  try {
    console.log("Subscription created:", subscription.id);

    // Get contractor info from metadata
    const contractorId = subscription.metadata?.contractorId;
    const category = subscription.metadata?.category;

    if (!contractorId || !category) {
      console.error(
        "Missing contractor ID or category in subscription metadata",
      );
      return;
    }

    const periodStart = getStripeSubscriptionPeriodStart(subscription);
    const periodEnd = getStripeSubscriptionPeriodEnd(subscription);
    if (!periodStart || !periodEnd) {
      throw new Error("STRIPE_SUBSCRIPTION_BILLING_PERIOD_MISSING");
    }

    // Check if subscription record already exists
    const existingSubscription = await prisma.contractorSubscription.findFirst({
      where: { stripeSubscriptionId: subscription.id },
    });

    if (existingSubscription) {
      // Update existing record
      await prisma.contractorSubscription.update({
        where: { id: existingSubscription.id },
        data: {
          status: subscription.status,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          nextBillingDate: periodEnd,
        },
      });
    } else {
      // Create new subscription record
      const categoryMap: Record<string, { name: string; price: number }> = {
        plumbing: { name: "Plumbing", price: 29.99 },
        electrical: { name: "Electrical", price: 29.99 },
        general: { name: "General Contracting", price: 29.99 },
        hvac: { name: "HVAC", price: 29.99 },
        roofing: { name: "Roofing", price: 29.99 },
        landscaping: { name: "Landscaping", price: 29.99 },
        painting: { name: "Painting", price: 29.99 },
        flooring: { name: "Flooring", price: 29.99 },
        kitchen: { name: "Kitchen Remodeling", price: 29.99 },
        bathroom: { name: "Bathroom Remodeling", price: 29.99 },
      };

      const categoryInfo = categoryMap[category] || {
        name: category,
        price: 29.99,
      };

      const now = new Date();
      // Treat all subscriptions as standard paid subscriptions; trials are not used.
      const trialEnd = null;
      const isTrialing = false;

      await prisma.$transaction(async (tx) => {
        await tx.contractorSubscription.create({
          data: {
            contractorId,
            category,
            status: subscription.status,
            monthlyPrice: categoryInfo.price,
            stripeSubscriptionId: subscription.id,
            stripeCustomerId: subscription.customer,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            nextBillingDate: periodEnd,
            trialStart: null,
            trialEnd: trialEnd,
            canClaimLeads: subscription.status === "active",
            canViewLeads: true,
          },
        });
        await tx.notification.create({
          data: {
            userId: contractorId,
            type: "SUBSCRIPTION_CREATED",
            title: "Subscription Activated!",
            message: `Your subscription for ${categoryInfo.name} is now active. You can start claiming leads!`,
            read: false,
          },
        });
      });
    }
  } catch (error) {
    console.error("Error handling subscription created:", error);
    throw error;
  }
}

// Handle subscription updated
async function handleSubscriptionUpdated(subscription: any) {
  await updateMonthlyCreditTopUpSubscription(subscription);
  if (subscription.metadata?.qxbMonthlyCreditTopUp === "true") return;
  try {
    console.log("[STRIPE WEBHOOK] Subscription updated:", subscription.id);
    const periodStart = getStripeSubscriptionPeriodStart(subscription);
    const periodEnd = getStripeSubscriptionPeriodEnd(subscription);
    if (!periodStart || !periodEnd) {
      throw new Error("STRIPE_SUBSCRIPTION_BILLING_PERIOD_MISSING");
    }

    // Update both ContractorSubscription and User tables
    // First update the legacy ContractorSubscription table if exists
    await prisma.$transaction(async (tx) => {
      await tx.contractorSubscription.updateMany({
        where: { stripeSubscriptionId: subscription.id },
        data: {
          status: subscription.status,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          nextBillingDate: periodEnd,
          cancelAtPeriodEnd: subscription.cancel_at_period_end,
          canceledAt: subscription.canceled_at
            ? new Date(subscription.canceled_at * 1000)
            : null,
        },
      });
      // Update the User table with tier-based subscription info
      await tx.user.updateMany({
        where: { stripeSubscriptionId: subscription.id },
        data: {
          subscriptionStatus: subscription.status,
          subscriptionCurrentPeriodEnd: periodEnd,
        },
      });
    });

    console.log(
      `[STRIPE WEBHOOK] Updated subscription status to ${subscription.status}`,
    );
  } catch (error) {
    console.error(
      "[STRIPE WEBHOOK] Error handling subscription updated:",
      error,
    );
    throw error;
  }
}

// Handle subscription deleted
async function handleSubscriptionDeleted(subscription: any) {
  const topUps = shouldHandleMonthlyCreditTopUpSubscription(subscription)
    ? await prisma.contractorMonthlyCreditTopUp.findMany({
        where: { stripeSubscriptionId: subscription.id },
        select: {
          id: true,
          contractorId: true,
          status: true,
          contractor: { select: { notifyMessageInApp: true } },
        },
      })
    : [];
  const activeTopUps = topUps.filter(
    (topUp) =>
      topUp.status !== "canceled" && topUp.status !== "checkout_failed",
  );
  if (activeTopUps.length) {
    await prisma.contractorMonthlyCreditTopUp.updateMany({
      where: {
        id: { in: activeTopUps.map((topUp) => topUp.id) },
      },
      data: {
        status: "canceled",
        cancelAtPeriodEnd: false,
        billingPeriodEnd: null,
      },
    });
    const notifyTopUps = activeTopUps.filter(
      (topUp) => topUp.contractor.notifyMessageInApp !== false,
    );
    if (notifyTopUps.length) {
      await prisma.notification.createMany({
        data: notifyTopUps.map((topUp) => ({
          id: getMonthlyCreditTopUpNotificationId("canceled", topUp.id),
          userId: topUp.contractorId,
          type: "MONTHLY_CREDIT_TOP_UP_CANCELED",
          title: "Monthly credit top-ups canceled",
          message:
            "Your recurring monthly credit top-up was canceled. No future automatic top-ups will be added.",
          payload: {
            actionUrl: "/contractor/subscriptions",
            topUpId: topUp.id,
          },
          relatedId: topUp.id,
          relatedType: "monthly_credit_top_up",
        })),
        skipDuplicates: true,
      });
    }
  }
  try {
    console.log("Subscription deleted:", subscription.id);

    // Update the subscription record in our database
    const cancelledSub = await prisma.contractorSubscription.findFirst({
      where: { stripeSubscriptionId: subscription.id },
      include: {
        contractor: {
          select: { id: true, email: true, name: true, displayName: true },
        },
      },
    });

    await prisma.contractorSubscription.updateMany({
      where: { stripeSubscriptionId: subscription.id },
      data: {
        status: "canceled",
        canceledAt: new Date(),
        canClaimLeads: false,
        canViewLeads: false,
      },
    });
    if (subscription.metadata?.qxbTrialReservationId) {
      await prisma.contractorIntroductoryTrial.updateMany({
        where: {
          stripeSubscriptionId: subscription.id,
          status: "trialing",
        },
        data: { status: "canceled" },
      });
      await prisma.user.updateMany({
        where: { stripeSubscriptionId: subscription.id },
        data: { subscriptionStatus: "canceled" },
      });
    }

    if (cancelledSub?.contractor?.email) {
      await sendSubscriptionCancelledEmail({
        contractor: {
          id: cancelledSub.contractor.id,
          email: cancelledSub.contractor.email,
          name:
            cancelledSub.contractor.displayName ?? cancelledSub.contractor.name,
        },
        category: cancelledSub.category ?? undefined,
        accessUntil: cancelledSub.currentPeriodEnd ?? null,
      }).catch((err) =>
        console.error("[EMAIL] sendSubscriptionCancelledEmail error:", err),
      );
    }
  } catch (error) {
    console.error("Error handling subscription deleted:", error);
    throw error;
  }
}

// Handle successful invoice payment
async function handleInvoicePaymentSucceeded(invoice: any) {
  await handleMonthlyCreditTopUpInvoicePaid(invoice);
  await grantProposedPlanCreditsForPaidInvoice(invoice);

  try {
    console.log("Invoice payment succeeded:", invoice.id);
    const subscriptionId = getInvoiceSubscriptionId(invoice);

    if (subscriptionId) {
      // Create a transaction record
      const subscription = await prisma.contractorSubscription.findFirst({
        where: { stripeSubscriptionId: subscriptionId },
      });
      const entitlementRows = await prisma.contractorSubscription.findMany({
        where: { stripeSubscriptionId: subscriptionId },
        select: { id: true },
      });

      if (subscription) {
        if (typeof invoice.id !== "string" || !invoice.id) {
          throw new Error("STRIPE_INVOICE_ID_REQUIRED");
        }
        const renewed = await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`stripe-ledger:${invoice.id}`}, 0))`;
          const existing = await tx.transaction.findFirst({
            where: {
              stripeInvoiceId: invoice.id,
              type: "subscription_payment",
              status: "completed",
            },
            select: { id: true },
          });
          if (existing) return false;
          await tx.transaction.create({
            data: {
              subscriptionId: subscription.id,
              userId: subscription.contractorId,
              type: "subscription_payment",
              amount: invoice.amount_paid / 100, // Convert from cents
              status: "completed",
              description: `Monthly subscription payment for ${subscription.category}`,
              category: subscription.category,
              stripeInvoiceId: invoice.id,
              stripeTransactionId: invoice.payment_intent,
              periodStart: new Date(invoice.period_start * 1000),
              periodEnd: new Date(invoice.period_end * 1000),
            },
          });

          // Reset monthly lead count for the new billing period
          await tx.contractorSubscription.updateMany({
            where: { stripeSubscriptionId: subscriptionId },
            data: {
              leadsThisMonth: 0,
              status: "active",
              canClaimLeads: true,
              canViewLeads: true,
              currentPeriodStart: new Date(invoice.period_start * 1000),
              currentPeriodEnd: new Date(invoice.period_end * 1000),
              nextBillingDate: new Date(invoice.period_end * 1000),
            },
          });
          return true;
        });
        if (!renewed) return;
        console.log(
          `[STRIPE WEBHOOK] Renewed ${entitlementRows.length} entitlement rows for subscription ${subscriptionId}`,
        );

        // AFFILIATE COMMISSION: 20% recurring
        // Find the contractor user via Stripe subscription ID and check for affiliate attribution
        try {
          const contractorUser = await prisma.user.findFirst({
            where: {
              OR: [
                { stripeCustomerId: invoice.customer as string },
                { stripeSubscriptionId: subscriptionId },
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
                update: {}, // Already recorded — no-op on retry
              });

              console.log(
                `[Affiliate] Commission $${commissionAmount} CAD queued → ${affiliate.referralCode} (invoice ${invoice.id})`,
              );
            }
          }
        } catch (affiliateError) {
          console.error(
            "[Affiliate] Error creating commission record:",
            affiliateError,
          );
          // Never fail the webhook over affiliate tracking
        }
      }

      // Send renewal receipt email
      if (subscription) {
        const contractorUser = await prisma.user.findUnique({
          where: { id: subscription.contractorId },
          select: {
            id: true,
            email: true,
            name: true,
            displayName: true,
            subscriptionPlan: true,
          },
        });
        if (contractorUser?.email) {
          await sendSubscriptionRenewalEmail({
            contractor: {
              id: contractorUser.id,
              email: contractorUser.email,
              name: contractorUser.displayName ?? contractorUser.name,
            },
            tier: contractorUser.subscriptionPlan ?? "HANDYMAN",
            amountPaid: (invoice.amount_paid as number) / 100,
            nextBillingDate: invoice.period_end
              ? new Date((invoice.period_end as number) * 1000)
              : null,
          }).catch((err) =>
            console.error("[EMAIL] sendSubscriptionRenewalEmail error:", err),
          );
        }
      }
    }
  } catch (error) {
    console.error("Error handling invoice payment succeeded:", error);
    throw error;
  }
}

async function grantProposedPlanCreditsForPaidInvoice(invoice: any) {
  if (
    !isSubscriptionCreditGrantsEnabled() ||
    invoice.status !== "paid" ||
    typeof invoice.amount_paid !== "number" ||
    invoice.amount_paid <= 0 ||
    invoice.currency?.toLowerCase() !== "cad"
  ) {
    return;
  }

  const stripeSubscriptionId = getInvoiceSubscriptionId(invoice);
  if (!stripeSubscriptionId) return;

  const subscription =
    await stripe.subscriptions.retrieve(stripeSubscriptionId);
  const grant = resolvePaidSubscriptionCreditGrant(
    {
      id: invoice.id,
      status: invoice.status,
      amountPaidCents: invoice.amount_paid,
      currency: invoice.currency,
      billingReason: invoice.billing_reason,
      periodEnd: invoice.period_end,
    },
    subscription.metadata,
  );
  if (grant) {
    const reservationId = subscription.metadata.qxbTrialReservationId;
    if (!reservationId) {
      throw new Error("PROPOSED_SUBSCRIPTION_RESERVATION_REQUIRED");
    }
    const trial = await prisma.contractorIntroductoryTrial.findUnique({
      where: { id: reservationId },
      include: {
        contractor: {
          select: {
            stripeCustomerId: true,
            billing: { select: { stripeCustomerId: true } },
          },
        },
      },
    });
    const customerId = getStripeId(subscription.customer);
    const linkedCustomerIds = [
      trial?.contractor.stripeCustomerId,
      trial?.contractor.billing?.stripeCustomerId,
    ].filter((value): value is string => Boolean(value));
    if (
      !trial ||
      trial.contractorId !== grant.contractorId ||
      trial.proposedPlanId !== grant.planId ||
      trial.stripeSubscriptionId !== stripeSubscriptionId ||
      !["trialing", "converted", "canceled"].includes(trial.status) ||
      !trial.trialStart ||
      !customerId ||
      getStripeId(invoice.customer) !== customerId ||
      new Set(linkedCustomerIds).size !== 1 ||
      !linkedCustomerIds.includes(customerId)
    ) {
      throw new Error(
        "PROPOSED_SUBSCRIPTION_INVOICE_OWNER_OR_ACTIVATION_INVALID",
      );
    }
    await grantPaidSubscriptionCredits(grant);
    await prisma.contractorIntroductoryTrial.updateMany({
      where: {
        id: reservationId,
        stripeSubscriptionId: stripeSubscriptionId,
        status: "trialing",
      },
      data: { status: "converted" },
    });
  }
}

// Handle failed invoice payment
async function handleInvoicePaymentFailed(invoice: any) {
  await handleMonthlyCreditTopUpInvoiceFailed(invoice);
  try {
    console.log("Invoice payment failed:", invoice.id);
    const subscriptionId = getInvoiceSubscriptionId(invoice);

    if (subscriptionId) {
      const subscription = await prisma.contractorSubscription.findFirst({
        where: { stripeSubscriptionId: subscriptionId },
      });
      const entitlementRows = await prisma.contractorSubscription.findMany({
        where: { stripeSubscriptionId: subscriptionId },
        select: { id: true },
      });

      if (subscription) {
        if (typeof invoice.id !== "string" || !invoice.id) {
          throw new Error("STRIPE_INVOICE_ID_REQUIRED");
        }
        const failed = await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`stripe-ledger:${invoice.id}`}, 0))`;
          const existing = await tx.transaction.findFirst({
            where: {
              stripeInvoiceId: invoice.id,
              type: "subscription_payment",
              status: { in: ["failed", "completed"] },
            },
            select: { id: true },
          });
          if (existing) return false;
          await tx.transaction.create({
            data: {
              subscriptionId: subscription.id,
              userId: subscription.contractorId,
              type: "subscription_payment",
              amount: invoice.amount_due / 100, // Convert from cents
              status: "failed",
              description: `Failed payment for ${subscription.category} subscription`,
              category: subscription.category,
              stripeInvoiceId: invoice.id,
            },
          });

          // Update subscription status to past_due
          await tx.contractorSubscription.updateMany({
            where: { stripeSubscriptionId: subscriptionId },
            data: {
              status: "past_due",
              canClaimLeads: false, // Restrict access until payment is resolved
            },
          });
          return true;
        });
        if (!failed) return;
        console.log(
          `[STRIPE WEBHOOK] Marked ${entitlementRows.length} entitlement rows past_due for subscription ${subscriptionId}`,
        );

        // Send payment-failed email to contractor
        const contractorUser = await prisma.user.findUnique({
          where: { id: subscription.contractorId },
          select: { id: true, email: true, name: true, displayName: true },
        });
        if (contractorUser?.email) {
          await sendPaymentFailedEmail({
            contractor: {
              id: contractorUser.id,
              email: contractorUser.email,
              name: contractorUser.displayName ?? contractorUser.name,
            },
            category: subscription.category ?? undefined,
            amountDue: (invoice.amount_due as number) / 100,
          }).catch((err) =>
            console.error("[EMAIL] sendPaymentFailedEmail error:", err),
          );
        }
      }
    }
  } catch (error) {
    console.error("Error handling invoice payment failed:", error);
    throw error;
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
