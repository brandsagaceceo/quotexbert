import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { resolveAuthUser } from "@/lib/server-auth";
import { isContractorMonthlyCreditTopUpsEnabled } from "@/lib/credit-flags";
import { PROPOSED_UNIVERSAL_CREDIT_PACKAGES } from "@/lib/proposed-contractor-plans";
import {
  getMonthlyCreditTopUpNotificationId,
  resolveMonthlyCreditTopUp,
} from "@/lib/contractor-monthly-credit-topups/policy";
import {
  resolveOwnedStripeCustomerId,
  StripeCustomerOwnershipError,
  type StripeCustomerReference,
} from "@/lib/stripe-customer-ownership";

export const dynamic = "force-dynamic";

function getSubscriptionPeriodEnd(subscription: {
  current_period_end?: number;
  items?: { data?: Array<{ current_period_end?: number }> };
}): Date | null {
  const timestamp =
    subscription.current_period_end ??
    subscription.items?.data?.[0]?.current_period_end;
  return typeof timestamp === "number" && Number.isSafeInteger(timestamp)
    ? new Date(timestamp * 1000)
    : null;
}

async function createTopUpCanceledNotification(
  contractorId: string,
  topUpId: string,
  message: string,
) {
  const contractor = await prisma.user.findUnique({
    where: { id: contractorId },
    select: { notifyMessageInApp: true },
  });
  if (contractor?.notifyMessageInApp === false) return;
  await prisma.notification.createMany({
    skipDuplicates: true,
    data: [
      {
        id: getMonthlyCreditTopUpNotificationId("canceled", topUpId),
        userId: contractorId,
        type: "MONTHLY_CREDIT_TOP_UP_CANCELED",
        title: "Monthly credit top-ups canceled",
        message,
        payload: {
          actionUrl: "/contractor/subscriptions",
          topUpId,
        },
        relatedId: topUpId,
        relatedType: "monthly_credit_top_up",
      },
    ],
  });
}

export async function GET() {
  const authResult = await resolveAuthUser();
  if ("error" in authResult) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status },
    );
  }

  const topUp = await prisma.contractorMonthlyCreditTopUp.findFirst({
    where: {
      contractorId: authResult.user.dbUserId,
      status: { notIn: ["canceled", "checkout_failed"] },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      priceCad: true,
      totalCredits: true,
      leadCredits: true,
      aiCredits: true,
      status: true,
      cancelAtPeriodEnd: true,
      billingPeriodEnd: true,
      lastPaymentFailedAt: true,
    },
  });

  return NextResponse.json({
    enabled: isContractorMonthlyCreditTopUpsEnabled(),
    packages: PROPOSED_UNIVERSAL_CREDIT_PACKAGES,
    topUp,
  });
}

export async function POST(request: Request) {
  if (!isContractorMonthlyCreditTopUpsEnabled()) {
    return NextResponse.json(
      { error: "Monthly automatic top-ups are not available." },
      { status: 503 },
    );
  }

  const authResult = await resolveAuthUser();
  if ("error" in authResult) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status },
    );
  }

  let createdTopUpId: string | null = null;
  let createdCheckoutSessionId: string | null = null;
  try {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "A valid JSON request body is required." },
        { status: 400 },
      );
    }
    if (body?.consent !== true) {
      return NextResponse.json(
        { error: "Explicit monthly billing consent is required." },
        { status: 400 },
      );
    }
    if (
      typeof body.priceCad !== "number" ||
      typeof body.leadCredits !== "number" ||
      typeof body.aiCredits !== "number"
    ) {
      return NextResponse.json(
        { error: "A valid package and credit allocation are required." },
        { status: 400 },
      );
    }

    const topUpPlan = resolveMonthlyCreditTopUp({
      priceCad: body.priceCad,
      leadCredits: body.leadCredits,
      aiCredits: body.aiCredits,
    });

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
        { error: "An active contractor account is required." },
        { status: 403 },
      );
    }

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

    const topUp = await prisma.contractorMonthlyCreditTopUp.create({
      data: {
        contractorId: contractor.id,
        ...topUpPlan,
        consentAt: new Date(),
        consentVersion: "monthly-credit-top-up-v1",
      },
    });
    createdTopUpId = topUp.id;

    const appUrl = process.env.NEXT_PUBLIC_URL || "https://www.quotexbert.com";
    const metadata = {
      qxbMonthlyCreditTopUp: "true",
      contractorId: contractor.id,
      topUpId: topUp.id,
      priceCad: String(topUpPlan.priceCad),
      totalCredits: String(topUpPlan.totalCredits),
      leadCredits: String(topUpPlan.leadCredits),
      aiCredits: String(topUpPlan.aiCredits),
    };
    const checkout = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      billing_address_collection: "required",
      automatic_tax: { enabled: true },
      tax_id_collection: { enabled: true },
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "cad",
            unit_amount: topUpPlan.priceCad * 100,
            recurring: { interval: "month" },
            product_data: {
              name: `Monthly QuoteXbert Credit Top-Up — $${topUpPlan.priceCad} CAD`,
              description: `${topUpPlan.totalCredits.toLocaleString("en-CA")} credits/month; ${topUpPlan.leadCredits.toLocaleString("en-CA")} lead and ${topUpPlan.aiCredits.toLocaleString("en-CA")} AI allocation.`,
            },
          },
          quantity: 1,
        },
      ],
      success_url: `${appUrl}/contractor/subscriptions?tab=credits&auto_top_up=success`,
      cancel_url: `${appUrl}/contractor/subscriptions?tab=credits&auto_top_up=canceled`,
      metadata,
      subscription_data: { metadata },
    });
    createdCheckoutSessionId = checkout.id;

    await prisma.contractorMonthlyCreditTopUp.update({
      where: { id: topUp.id },
      data: { stripeCheckoutSessionId: checkout.id },
    });

    return NextResponse.json({
      success: true,
      checkoutUrl: checkout.url,
    });
  } catch (error) {
    if (createdCheckoutSessionId) {
      try {
        await stripe.checkout.sessions.expire(createdCheckoutSessionId);
      } catch (expireError) {
        console.error(
          "[Monthly credit top-up] Failed to expire orphaned checkout:",
          expireError,
        );
      }
    }
    if (createdTopUpId) {
      await prisma.contractorMonthlyCreditTopUp.updateMany({
        where: { id: createdTopUpId, status: "pending" },
        data: { status: "checkout_failed" },
      });
    }
    if (error instanceof StripeCustomerOwnershipError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "A monthly credit top-up is already scheduled." },
        { status: 409 },
      );
    }
    if (error instanceof Error && error.message.startsWith("MONTHLY_TOP_UP_")) {
      return NextResponse.json(
        { error: "Choose a valid package and credit allocation." },
        { status: 400 },
      );
    }
    console.error("[Monthly credit top-up] Failed to create checkout:", error);
    return NextResponse.json(
      { error: "Unable to create a monthly top-up checkout." },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  const authResult = await resolveAuthUser();
  if ("error" in authResult) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status },
    );
  }

  const topUp = await prisma.contractorMonthlyCreditTopUp.findFirst({
    where: {
      contractorId: authResult.user.dbUserId,
      status: { notIn: ["canceled", "checkout_failed"] },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!topUp) {
    return NextResponse.json(
      { error: "No scheduled monthly top-up was found." },
      { status: 404 },
    );
  }

  try {
    if (topUp.status === "pending") {
      if (topUp.stripeCheckoutSessionId) {
        await stripe.checkout.sessions.expire(topUp.stripeCheckoutSessionId);
      }
      await prisma.contractorMonthlyCreditTopUp.update({
        where: { id: topUp.id },
        data: { status: "canceled" },
      });
      await createTopUpCanceledNotification(
        topUp.contractorId,
        topUp.id,
        "The pending recurring credit top-up checkout was canceled.",
      );
      return NextResponse.json({ success: true, canceled: true });
    }

    if (!topUp.stripeSubscriptionId) {
      return NextResponse.json(
        { error: "The billing subscription is not ready to cancel." },
        { status: 409 },
      );
    }

    if (topUp.status === "incomplete_expired") {
      await prisma.contractorMonthlyCreditTopUp.update({
        where: { id: topUp.id },
        data: { status: "canceled", cancelAtPeriodEnd: false },
      });
      await createTopUpCanceledNotification(
        topUp.contractorId,
        topUp.id,
        "Your recurring monthly credit top-up was canceled.",
      );
      return NextResponse.json({ success: true, canceled: true });
    }

    if (topUp.status === "incomplete") {
      const canceled = await stripe.subscriptions.cancel(
        topUp.stripeSubscriptionId,
      );
      if (canceled.status !== "canceled") {
        throw new Error("MONTHLY_TOP_UP_INCOMPLETE_CANCELLATION_NOT_CONFIRMED");
      }
      await prisma.contractorMonthlyCreditTopUp.update({
        where: { id: topUp.id },
        data: {
          status: "canceled",
          cancelAtPeriodEnd: false,
        },
      });
      await createTopUpCanceledNotification(
        topUp.contractorId,
        topUp.id,
        "Your recurring monthly credit top-up was canceled.",
      );
      return NextResponse.json({ success: true, canceled: true });
    }

    if (topUp.cancelAtPeriodEnd || topUp.status === "cancel_at_period_end") {
      return NextResponse.json({
        success: true,
        cancelAtPeriodEnd: true,
        billingPeriodEnd: topUp.billingPeriodEnd?.toISOString() ?? null,
      });
    }

    const subscription = await stripe.subscriptions.update(
      topUp.stripeSubscriptionId,
      { cancel_at_period_end: true },
    );
    if (!subscription.cancel_at_period_end) {
      throw new Error("MONTHLY_TOP_UP_CANCELLATION_NOT_CONFIRMED");
    }
    const billingPeriodEnd =
      getSubscriptionPeriodEnd(subscription) ?? topUp.billingPeriodEnd;
    await prisma.contractorMonthlyCreditTopUp.update({
      where: { id: topUp.id },
      data: {
        status: "cancel_at_period_end",
        cancelAtPeriodEnd: subscription.cancel_at_period_end,
        billingPeriodEnd,
      },
    });
    await createTopUpCanceledNotification(
      topUp.contractorId,
      topUp.id,
      `Cancellation is scheduled for ${billingPeriodEnd?.toLocaleDateString("en-CA") ?? "the end of the current billing period"}; no future top-ups will be added after that date.`,
    );
    return NextResponse.json({
      success: true,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      billingPeriodEnd: billingPeriodEnd?.toISOString() ?? null,
    });
  } catch (error) {
    console.error("[Monthly credit top-up] Failed to cancel schedule:", error);
    return NextResponse.json(
      { error: "Unable to cancel the monthly top-up. Please try again." },
      { status: 500 },
    );
  }
}
