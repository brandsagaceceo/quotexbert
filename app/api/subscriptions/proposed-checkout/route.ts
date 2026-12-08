import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { resolveAuthUser } from "@/lib/server-auth";
import {
  isProposedSubscriptionsEnabled,
} from "@/lib/credit-flags";
import {
  getProposedPlanCategoryIds,
  isAutomaticTrialBusinessVerificationAvailable,
  PROPOSED_CONTRACTOR_PLANS,
  PROPOSED_TRIAL,
} from "@/lib/proposed-contractor-plans";
import {
  resolveOwnedStripeCustomerId,
  StripeCustomerOwnershipError,
  type StripeCustomerReference,
} from "@/lib/stripe-customer-ownership";

export async function POST(request: Request) {
  if (!isProposedSubscriptionsEnabled()) {
    return NextResponse.json(
      { success: false, error: "Proposed subscription checkout is not available." },
      { status: 503 },
    );
  }

  const authResult = await resolveAuthUser();
  if ("error" in authResult) {
    return NextResponse.json(
      { success: false, error: authResult.error },
      { status: authResult.status },
    );
  }

  let reservationId: string | null = null;
  let checkoutSessionCreated = false;
  try {
    const body = await request.json();
    const planId = body?.planId;
    const plan =
      typeof planId === "string"
        ? PROPOSED_CONTRACTOR_PLANS.find((candidate) => candidate.id === planId)
        : undefined;
    if (!plan) {
      return NextResponse.json(
        { success: false, error: "Select a valid proposed contractor plan." },
        { status: 400 },
      );
    }
    if (getProposedPlanCategoryIds(plan.id).length === 0) {
      return NextResponse.json(
        { success: false, error: "This plan has no configured trade categories." },
        { status: 409 },
      );
    }

    const contractor = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      include: { billing: true },
    });
    if (
      !contractor ||
      contractor.role !== "contractor" ||
      !contractor.isActive
    ) {
      return NextResponse.json(
        { success: false, error: "An active contractor account is required." },
        { status: 403 },
      );
    }

    if (!isAutomaticTrialBusinessVerificationAvailable()) {
      return NextResponse.json(
        {
          success: false,
          error:
            "The introductory trial is unavailable until business eligibility can be reviewed. No checkout was started.",
        },
        { status: 409 },
      );
    }

    const existingSubscriptionCount =
      await prisma.contractorSubscription.count({
        where: { contractorId: contractor.id },
      });
    if (
      existingSubscriptionCount > 0 ||
      contractor.stripeSubscriptionId ||
      contractor.subscriptionPlan ||
      contractor.subscriptionStatus
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Proposed subscriptions are limited to contractor accounts without existing subscription records.",
        },
        { status: 409 },
      );
    }

    const reservation = await prisma.$transaction(
      async (tx) => {
        const existing = await tx.contractorIntroductoryTrial.findUnique({
          where: { contractorId: contractor.id },
        });
        if (existing && existing.status !== "available") return null;

        if (existing) {
          return tx.contractorIntroductoryTrial.update({
            where: { id: existing.id },
            data: {
              status: "pending",
              proposedPlanId: plan.id,
              stripeCheckoutSessionId: null,
              stripeSubscriptionId: null,
              trialStart: null,
              trialEnd: null,
            },
          });
        }

        return tx.contractorIntroductoryTrial.create({
          data: {
            contractorId: contractor.id,
            proposedPlanId: plan.id,
            status: "pending",
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (!reservation) {
      return NextResponse.json(
        {
          success: false,
          error: "This contractor business account has already used its trial.",
        },
        { status: 409 },
      );
    }
    reservationId = reservation.id;

    const customerId = await resolveOwnedStripeCustomerId({
      userId: contractor.id,
      email: contractor.email,
      name: contractor.name,
      userStripeCustomerId: contractor.stripeCustomerId,
      billingStripeCustomerId: contractor.billing?.stripeCustomerId ?? null,
      retrieveCustomer: async (id): Promise<StripeCustomerReference> => {
        const customer = await stripe.customers.retrieve(id);
        if ("deleted" in customer && customer.deleted) {
          return { id: customer.id, deleted: true, metadata: {} };
        }
        return { id: customer.id, metadata: customer.metadata };
      },
      createCustomer: async (params): Promise<StripeCustomerReference> => {
        const customer = await stripe.customers.create({
          ...params,
          metadata: { ...params.metadata, role: "contractor" },
        });
        return { id: customer.id, metadata: customer.metadata };
      },
    });

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: contractor.id },
        data: { stripeCustomerId: customerId },
      });
      await tx.contractorBilling.upsert({
        where: { userId: contractor.id },
        create: { userId: contractor.id, stripeCustomerId: customerId },
        update: { stripeCustomerId: customerId },
      });
    });

    const appUrl =
      process.env.NEXT_PUBLIC_URL || "https://www.quotexbert.com";
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      payment_method_types: ["card"],
      payment_method_collection: "always",
      line_items: [
        {
          price_data: {
            currency: "cad",
            unit_amount: plan.monthlyPriceCad * 100,
            recurring: { interval: "month" },
            product_data: {
              name: `${plan.name} Plan`,
              description:
                `Seven-day introductory trial, then $${plan.monthlyPriceCad} CAD/month. ` +
                "Cancel before the trial ends to avoid the first monthly charge.",
              metadata: { proposedPlanId: plan.id },
            },
          },
          quantity: 1,
        },
      ],
      subscription_data: {
        trial_period_days: PROPOSED_TRIAL.durationDays,
        metadata: {
          contractorId: contractor.id,
          qxbProposedPlanId: plan.id,
          qxbTrialReservationId: reservation.id,
        },
      },
      success_url: `${appUrl}/contractor/subscriptions?proposed_trial=started&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/contractor/subscriptions?proposed_trial=canceled`,
      metadata: {
        contractorId: contractor.id,
        qxbProposedPlanId: plan.id,
        qxbTrialReservationId: reservation.id,
      },
    });
    checkoutSessionCreated = true;

    const linkedReservation =
      await prisma.contractorIntroductoryTrial.updateMany({
        where: {
          id: reservation.id,
          contractorId: contractor.id,
          status: "pending",
        },
        data: { stripeCheckoutSessionId: session.id },
      });
    if (linkedReservation.count !== 1) {
      const currentReservation =
        await prisma.contractorIntroductoryTrial.findUnique({
          where: { id: reservation.id },
          select: { status: true, stripeSubscriptionId: true },
        });
      if (
        currentReservation?.status !== "trialing" ||
        !currentReservation.stripeSubscriptionId
      ) {
        throw new Error("CONTRACTOR_TRIAL_RESERVATION_CHANGED");
      }
    }

    return NextResponse.json({ success: true, checkoutUrl: session.url });
  } catch (error) {
    if (reservationId && !checkoutSessionCreated) {
      await prisma.contractorIntroductoryTrial.updateMany({
        where: { id: reservationId, status: "pending" },
        data: { status: "available", stripeCheckoutSessionId: null },
      });
    }
    if (error instanceof StripeCustomerOwnershipError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 409 },
      );
    }
    if (
      error instanceof Error &&
      error.message === "CONTRACTOR_TRIAL_RESERVATION_CHANGED"
    ) {
      console.error("[Proposed subscription checkout] Reservation changed", error);
      return NextResponse.json(
        { success: false, error: "The trial reservation could not be completed." },
        { status: 409 },
      );
    }
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { success: false, error: "This contractor business account has already used its trial." },
        { status: 409 },
      );
    }
    console.error("[Proposed subscription checkout] Failed:", error);
    return NextResponse.json(
      { success: false, error: "Unable to create the proposed subscription checkout." },
      { status: 500 },
    );
  }
}
