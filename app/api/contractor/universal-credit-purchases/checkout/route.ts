import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { resolveAuthUser } from "@/lib/server-auth";
import {
  isContractorAiCreditSpendingEnabled,
  isUniversalCreditPurchasesEnabled,
  isUniversalAiCreditFallbackEnabled,
} from "@/lib/credit-flags";
import { isContractorAutoPilotDatabaseReady } from "@/lib/contractor-autopilot/flags";
import {
  PROPOSED_UNIVERSAL_CREDIT_PACKAGES,
} from "@/lib/proposed-contractor-plans";
import {
  validateUniversalCreditPurchaseAllocation,
} from "@/lib/universal-credit-allocation";
import {
  contractorStripeCustomerCallbacks,
  resolveOwnedStripeCustomerId,
  StripeCustomerOwnershipError,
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
    let body: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json(
          { success: false, error: "A valid purchase request is required." },
          { status: 400 },
        );
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { success: false, error: "A valid purchase request is required." },
        { status: 400 },
      );
    }
    const idempotencyKey = request.headers.get("Idempotency-Key")?.trim();
    if (body?.consent !== true) {
      return NextResponse.json(
        { success: false, error: "Explicit one-time purchase consent is required." },
        { status: 400 },
      );
    }
    if (
      !idempotencyKey ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        idempotencyKey,
      )
    ) {
      return NextResponse.json(
        { success: false, error: "A valid purchase request ID is required." },
        { status: 400 },
      );
    }
    const priceCad = body?.priceCad;
    const leadCredits = body?.leadCredits;
    const aiCredits = body?.aiCredits;
    if (
      typeof priceCad !== "number" ||
      typeof leadCredits !== "number" ||
      typeof aiCredits !== "number"
    ) {
      return NextResponse.json(
        { success: false, error: "Select a valid package and credit allocation." },
        { status: 400 },
      );
    }
    if (aiCredits > 0 && !isContractorAiCreditSpendingEnabled()) {
      return NextResponse.json(
        { success: false, error: "AI credit purchases are unavailable until prepaid AI spending is enabled." },
        { status: 503 },
      );
    }
    if (
      aiCredits > 0 &&
      (!isUniversalAiCreditFallbackEnabled() ||
        !isContractorAutoPilotDatabaseReady())
    ) {
      return NextResponse.json(
        { success: false, error: "Purchased AI credit use is not enabled." },
        { status: 503 },
      );
    }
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
    if (aiCredits > 0) {
      const contractorAiSettings =
        await prisma.contractorAutoPilotSettings.findUnique({
          where: { contractorId: contractor.id },
          select: { allowUniversalCreditFallback: true },
        });
      if (contractorAiSettings?.allowUniversalCreditFallback !== true) {
        return NextResponse.json(
          { success: false, error: "Enable purchased AI credit use before buying this allocation." },
          { status: 403 },
        );
      }
    }

    const customerId = await resolveOwnedStripeCustomerId({
      userId: contractor.id,
      email: contractor.email,
      name: contractor.name,
      userStripeCustomerId: contractor.stripeCustomerId,
      billingStripeCustomerId: contractor.billing?.stripeCustomerId ?? null,
      ...contractorStripeCustomerCallbacks(stripe.customers),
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
    }, { idempotencyKey });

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
