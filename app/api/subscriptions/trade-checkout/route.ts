import { NextRequest, NextResponse } from "next/server";
import { isBillingFeatureEnabled } from "@/lib/billing-feature-flags";
import { getPromotionalCreditGrantCap } from "@/lib/lead-credit-policy";
import { getContractorSubscriptionHistory } from "@/lib/contractor-subscription-history";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { getIntroPromotionalLeadCredits } from "@/lib/lead-credit-policy";
import {
  getTradeSubscriptionPriceId,
  NEW_TRADE_SUBSCRIPTION_TRIAL_DAYS,
  resolveTradeSubscriptionCategory,
} from "@/lib/trade-subscription-catalog";
import {
  resolveOwnedStripeCustomerId,
  StripeCustomerOwnershipError,
  type StripeCustomerReference,
} from "@/lib/stripe-customer-ownership";
import { resolveAuthUser } from "@/lib/server-auth";
import { readJsonRequest } from "@/lib/request-json";

function isPrismaUniqueError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

export async function POST(request: NextRequest) {
  let attemptId: string | null = null;
  try {
    if (!isBillingFeatureEnabled("CONTRACTOR_TRADE_SUBSCRIPTIONS")) {
      return NextResponse.json(
        { error: "New trade subscription checkout is disabled pending approval." },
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
    const contractor = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      include: { billing: true },
    });
    if (!contractor || contractor.role !== "contractor" || !contractor.isActive) {
      return NextResponse.json(
        { error: "Active contractor access is required." },
        { status: 403 },
      );
    }
    const history = await getContractorSubscriptionHistory(contractor.id);
    if (history.hasLegacyHistory) {
      return NextResponse.json(
        { error: "Legacy subscribers must continue using their existing subscription options." },
        { status: 409 },
      );
    }

    const clientToken = request.headers.get("Idempotency-Key") ?? "";
    if (!/^[A-Za-z0-9._:-]{8,120}$/.test(clientToken)) {
      return NextResponse.json(
        { error: "A valid checkout idempotency key is required." },
        { status: 400 },
      );
    }
    const parsedBody = await readJsonRequest(request);
    if (!parsedBody.ok) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const body = parsedBody.value;
    const categoryInput =
      body && typeof body === "object" && "category" in body
        ? body.category
        : undefined;
    if (typeof categoryInput !== "string") {
      return NextResponse.json(
        { error: "A trade category is required." },
        { status: 400 },
      );
    }
    const category = resolveTradeSubscriptionCategory(categoryInput);
    if (!category) {
      return NextResponse.json(
        { error: "This trade category is not supported." },
        { status: 400 },
      );
    }
    const existingCategory = await prisma.contractorSubscription.findUnique({
      where: {
        contractorId_category: { contractorId: contractor.id, category },
      },
      select: { status: true, billingModel: true },
    });
    if (
      existingCategory &&
      existingCategory.billingModel === "per_trade" &&
      ["active", "trialing", "past_due"].includes(existingCategory.status)
    ) {
      return NextResponse.json(
        { error: "You already have an active subscription for this trade." },
        { status: 409 },
      );
    }
    const priceId = getTradeSubscriptionPriceId(category);
    if (!priceId) {
      return NextResponse.json(
        { error: "Pricing is not configured for this trade." },
        { status: 503 },
      );
    }
    const price = await stripe.prices.retrieve(priceId);
    if (
      !price.active ||
      price.type !== "recurring" ||
      price.recurring?.interval !== "month" ||
      price.unit_amount === null ||
      price.unit_amount <= 0
    ) {
      return NextResponse.json(
        { error: "Trade checkout requires an active monthly Stripe Price." },
        { status: 503 },
      );
    }

    let customerId: string;
    try {
      customerId = await resolveOwnedStripeCustomerId({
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
          const customer = await stripe.customers.create(params, {
            idempotencyKey: `contractor-stripe-customer:${contractor.id}`,
          });
          return { id: customer.id, metadata: customer.metadata };
        },
      });
    } catch (error) {
      if (error instanceof StripeCustomerOwnershipError) {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }
      throw error;
    }

    await prisma.$transaction(async (transaction) => {
      await transaction.user.update({
        where: { id: contractor.id },
        data: { stripeCustomerId: customerId },
      });
      if (contractor.billing) {
        await transaction.contractorBilling.update({
          where: { id: contractor.billing.id },
          data: { stripeCustomerId: customerId },
        });
      } else {
        await transaction.contractorBilling.create({
          data: { userId: contractor.id, stripeCustomerId: customerId },
        });
      }
    });

    const idempotencyKey = `${contractor.id}:${clientToken}`;
    await prisma.contractorTradeCheckoutAttempt.updateMany({
      where: {
        contractorId: contractor.id,
        category,
        status: "pending",
        expiresAt: { lte: new Date() },
      },
      data: { status: "expired", pendingTradeKey: null },
    });
    const existing = await prisma.contractorTradeCheckoutAttempt.findUnique({
      where: { idempotencyKey },
    });
    if (existing) {
      if (
        existing.contractorId !== contractor.id ||
        existing.category !== category ||
        existing.stripePriceId !== priceId
      ) {
        return NextResponse.json(
          { error: "This checkout idempotency key was already used." },
          { status: 409 },
        );
      }
      if (existing.status !== "pending" || existing.expiresAt <= new Date()) {
        return NextResponse.json(
          { error: "This trade checkout is closed. Start a new checkout." },
          { status: 409 },
        );
      }
      attemptId = existing.id;
      if (existing.checkoutSessionId) {
        const existingSession = await stripe.checkout.sessions.retrieve(
          existing.checkoutSessionId,
        );
        if (existingSession.status === "open" && existingSession.url) {
          return NextResponse.json({ url: existingSession.url });
        }
        return NextResponse.json(
          { error: "This trade checkout is no longer open. Start a new checkout." },
          { status: 409 },
        );
      }
    } else {
      const activeAttempt =
        await prisma.contractorTradeCheckoutAttempt.findFirst({
          where: {
            contractorId: contractor.id,
            category,
            status: "pending",
            expiresAt: { gt: new Date() },
          },
        });
      if (activeAttempt) {
        return NextResponse.json(
          { error: "A checkout for this trade is already in progress." },
          { status: 409 },
        );
      }

      const trialDays = history.hasAnyHistory
        ? 0
        : NEW_TRADE_SUBSCRIPTION_TRIAL_DAYS;
      const promoEnabled =
        trialDays > 0 &&
        isBillingFeatureEnabled("LEAD_PROMOTIONAL_GRANTS");
      const promoCredits = promoEnabled
        ? getIntroPromotionalLeadCredits() ?? 0
        : 0;
      const promoCap = getPromotionalCreditGrantCap();
      if (promoCredits > 0 && (promoCap === null || promoCredits > promoCap)) {
        return NextResponse.json(
          { error: "Promotional credit settings are incomplete or exceed the grant cap." },
          { status: 503 },
        );
      }
      try {
        const attempt = await prisma.contractorTradeCheckoutAttempt.create({
          data: {
            contractorId: contractor.id,
            category,
            stripePriceId: priceId,
            monthlyAmountCents: price.unit_amount,
            currency: price.currency,
            trialDays,
            promotionalCredits: promoCredits,
            idempotencyKey,
            pendingTradeKey: `${contractor.id}:${category}`,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          },
        });
        attemptId = attempt.id;
      } catch (error) {
        if (!isPrismaUniqueError(error)) throw error;
        return NextResponse.json(
          { error: "A checkout for this trade is already in progress." },
          { status: 409 },
        );
      }
    }

    if (!attemptId) {
      throw new Error("Trade checkout attempt could not be established.");
    }
    const attempt = await prisma.contractorTradeCheckoutAttempt.findUniqueOrThrow({
      where: { id: attemptId },
    });
    const session = await stripe.checkout.sessions.create(
      {
        customer: customerId,
        mode: "subscription",
        payment_method_types: ["card"],
        payment_method_collection: "always",
        line_items: [{ price: priceId, quantity: 1 }],
        subscription_data: {
          ...(attempt.trialDays > 0
            ? { trial_period_days: attempt.trialDays }
            : {}),
          metadata: {
            kind: "trade_subscription",
            contractorId: contractor.id,
            category,
            stripePriceId: priceId,
            checkoutAttemptId: attempt.id,
          },
        },
        success_url: `${process.env.NEXT_PUBLIC_URL || "https://www.quotexbert.com"}/contractor/subscriptions?trade_success=true`,
        cancel_url: `${process.env.NEXT_PUBLIC_URL || "https://www.quotexbert.com"}/contractor/subscriptions?trade_cancelled=true&trade_attempt_id=${attempt.id}`,
        expires_at: Math.floor(attempt.expiresAt.getTime() / 1000),
        metadata: {
          kind: "trade_subscription",
          contractorId: contractor.id,
          category,
          stripePriceId: priceId,
          checkoutAttemptId: attempt.id,
        },
      },
      {
        idempotencyKey: `trade-subscription-checkout:${attempt.id}`,
      },
    );
    if (!session.url) {
      throw new Error("Stripe did not return a trade checkout URL.");
    }
    await prisma.contractorTradeCheckoutAttempt.update({
      where: { id: attempt.id },
      data: { checkoutSessionId: session.id },
    });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("Could not create new trade checkout:", error);
    return NextResponse.json(
      { error: "Unable to start trade subscription checkout." },
      { status: 500 },
    );
  }
}
