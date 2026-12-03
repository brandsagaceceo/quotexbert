import { NextRequest, NextResponse } from "next/server";
import { isBillingFeatureEnabled } from "@/lib/billing-feature-flags";
import { prisma } from "@/lib/prisma";
import { getLeadCreditPackage } from "@/lib/lead-credit-packages";
import { stripe } from "@/lib/stripe";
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
  try {
    if (!isBillingFeatureEnabled("LEAD_CREDIT_PURCHASES")) {
      return NextResponse.json(
        { error: "Lead credit purchases are disabled pending approval." },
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

    const idempotencyToken = request.headers.get("Idempotency-Key") ?? "";
    if (!/^[A-Za-z0-9._:-]{8,120}$/.test(idempotencyToken)) {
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
    const packageId =
      body && typeof body === "object" && "packageId" in body
        ? body.packageId
        : undefined;
    if (typeof packageId !== "string") {
      return NextResponse.json(
        { error: "A credit package is required." },
        { status: 400 },
      );
    }
    const creditPackage = getLeadCreditPackage(packageId);
    if (!creditPackage) {
      return NextResponse.json(
        { error: "That credit package is not configured." },
        { status: 400 },
      );
    }

    const price = await stripe.prices.retrieve(creditPackage.priceId);
    if (
      !price.active ||
      price.type !== "one_time" ||
      price.unit_amount === null ||
      price.unit_amount <= 0
    ) {
      return NextResponse.json(
        { error: "Credit checkout requires an active one-time Stripe Price." },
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

    const purchaseKey = `${contractor.id}:${idempotencyToken}`;
    let purchase = await prisma.leadCreditPurchase.findUnique({
      where: { idempotencyKey: purchaseKey },
    });
    if (purchase) {
      if (
        purchase.contractorId !== contractor.id ||
        purchase.packageId !== creditPackage.id ||
        purchase.stripePriceId !== creditPackage.priceId ||
        purchase.credits !== creditPackage.credits ||
        purchase.amountCents !== price.unit_amount ||
        purchase.currency !== price.currency
      ) {
        return NextResponse.json(
          { error: "This checkout idempotency key was already used." },
          { status: 409 },
        );
      }
      if (purchase.status !== "pending") {
        return NextResponse.json(
          { error: "This credit checkout has already been completed or closed." },
          { status: 409 },
        );
      }
      if (purchase.checkoutSessionId) {
        const existingSession = await stripe.checkout.sessions.retrieve(
          purchase.checkoutSessionId,
        );
        if (existingSession.status === "open" && existingSession.url) {
          return NextResponse.json({ url: existingSession.url });
        }
        return NextResponse.json(
          { error: "This credit checkout is no longer open. Start a new checkout." },
          { status: 409 },
        );
      }
    } else {
      try {
        purchase = await prisma.leadCreditPurchase.create({
          data: {
            contractorId: contractor.id,
            idempotencyKey: purchaseKey,
            packageId: creditPackage.id,
            stripePriceId: creditPackage.priceId,
            credits: creditPackage.credits,
            amountCents: price.unit_amount,
            currency: price.currency,
          },
        });
      } catch (error) {
        if (!isPrismaUniqueError(error)) throw error;
        purchase = await prisma.leadCreditPurchase.findUnique({
          where: { idempotencyKey: purchaseKey },
        });
        if (
          !purchase ||
          purchase.contractorId !== contractor.id ||
          purchase.packageId !== creditPackage.id ||
          purchase.stripePriceId !== creditPackage.priceId ||
          purchase.credits !== creditPackage.credits ||
          purchase.amountCents !== price.unit_amount ||
          purchase.currency !== price.currency
        ) {
          return NextResponse.json(
            { error: "This checkout idempotency key was already used." },
            { status: 409 },
          );
        }
      }
    }

    const session = await stripe.checkout.sessions.create(
      {
        customer: customerId,
        mode: "payment",
        payment_method_types: ["card"],
        line_items: [{ price: creditPackage.priceId, quantity: 1 }],
        success_url: `${process.env.NEXT_PUBLIC_URL || "https://www.quotexbert.com"}/contractor/dashboard?credit_purchase=success&purchase_id=${purchase.id}`,
        cancel_url: `${process.env.NEXT_PUBLIC_URL || "https://www.quotexbert.com"}/contractor/dashboard?credit_purchase=canceled&purchase_id=${purchase.id}`,
        metadata: {
          kind: "lead_credit_purchase",
          purchaseId: purchase.id,
          contractorId: contractor.id,
          packageId: creditPackage.id,
        },
      },
      { idempotencyKey: `lead-credit-checkout:${purchase.id}` },
    );
    if (!session.url) {
      throw new Error("Stripe did not return a credit checkout URL.");
    }
    await prisma.leadCreditPurchase.update({
      where: { id: purchase.id },
      data: { checkoutSessionId: session.id },
    });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("Could not create lead-credit checkout:", error);
    return NextResponse.json(
      { error: "Unable to start lead-credit checkout." },
      { status: 500 },
    );
  }
}
