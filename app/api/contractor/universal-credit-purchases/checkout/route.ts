import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { resolveAuthUser } from "@/lib/server-auth";
import {
  isUniversalCreditPurchasesEnabled,
} from "@/lib/credit-flags";
import {
  PROPOSED_UNIVERSAL_CREDIT_PACKAGES,
} from "@/lib/proposed-contractor-plans";
import {
  validateUniversalCreditPurchaseAllocation,
} from "@/lib/universal-credit-allocation";
import {
  resolveOwnedStripeCustomerId,
  StripeCustomerOwnershipError,
  type StripeCustomerReference,
} from "@/lib/stripe-customer-ownership";

export async function POST(request: Request) {
  if (!isUniversalCreditPurchasesEnabled()) {
    return NextResponse.json(
      { success: false, error: "Universal credit purchases are not available." },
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

  try {
    const body = await request.json();
    const priceCad = body?.priceCad;
    const leadCredits = body?.leadCredits;
    const aiCredits = body?.aiCredits;
    const creditPackage = PROPOSED_UNIVERSAL_CREDIT_PACKAGES.find(
      (candidate) => candidate.priceCad === priceCad,
    );
    if (!creditPackage) {
      return NextResponse.json(
        { success: false, error: "Select a valid universal credit package." },
        { status: 400 },
      );
    }

    try {
      validateUniversalCreditPurchaseAllocation(
        creditPackage.credits,
        leadCredits,
        aiCredits,
      );
    } catch (error) {
      return NextResponse.json(
        {
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "Credit allocations must equal the package total.",
        },
        { status: 400 },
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
      mode: "payment",
      customer: customerId,
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "cad",
            unit_amount: creditPackage.priceCad * 100,
            product_data: {
              name: `${creditPackage.credits.toLocaleString("en-CA")} QuoteXbert Credits`,
              description:
                "Universal credits allocated between lead unlocks and personal AI usage.",
            },
          },
          quantity: 1,
        },
      ],
      success_url: `${appUrl}/contractor/subscriptions?credit_purchase=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/contractor/subscriptions?credit_purchase=canceled`,
      metadata: {
        qxbCreditPurchase: "true",
        contractorId: contractor.id,
        priceCad: String(creditPackage.priceCad),
        totalCredits: String(creditPackage.credits),
        leadCredits: String(leadCredits),
        aiCredits: String(aiCredits),
      },
    });

    return NextResponse.json({ success: true, checkoutUrl: session.url });
  } catch (error) {
    if (error instanceof StripeCustomerOwnershipError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 409 },
      );
    }
    console.error(
      "[Universal credit checkout] Failed to create checkout session:",
      error,
    );
    return NextResponse.json(
      { success: false, error: "Unable to create a credit purchase session." },
      { status: 500 },
    );
  }
}
