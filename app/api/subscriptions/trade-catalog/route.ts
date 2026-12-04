import { NextResponse } from "next/server";
import { isBillingFeatureEnabled } from "@/lib/billing-feature-flags";
import { getContractorSubscriptionHistory } from "@/lib/contractor-subscription-history";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { resolveTradeSubscriptionCategory, parseTradeSubscriptionPriceCatalog, NEW_TRADE_SUBSCRIPTION_TRIAL_DAYS } from "@/lib/trade-subscription-catalog";
import { SIMPLE_CATEGORIES } from "@/lib/categories";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json(
        { error: authResult.error },
        { status: authResult.status },
      );
    }
    const contractor = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      select: { id: true, role: true, isActive: true },
    });
    if (!contractor || contractor.role !== "contractor" || !contractor.isActive) {
      return NextResponse.json(
        { error: "Active contractor access is required." },
        { status: 403 },
      );
    }

    const history = await getContractorSubscriptionHistory(contractor.id);
    const eligible = !history.hasLegacyHistory;
    const trialDays = history.hasAnyHistory
      ? 0
      : NEW_TRADE_SUBSCRIPTION_TRIAL_DAYS;
    const subscribedCategories = history.tradeSubscriptions
      .filter((subscription) =>
        ["active", "trialing"].includes(subscription.status),
      )
      .map((subscription) => subscription.category);
    const enabled = isBillingFeatureEnabled("CONTRACTOR_TRADE_SUBSCRIPTIONS");
    if (!eligible || !enabled) {
      return NextResponse.json({
        eligible,
        enabled: false,
        trialDays,
        subscribedCategories,
        categories: [],
        message: !eligible
          ? "This account has a legacy subscription. Existing subscription options remain available."
          : "New trade subscription checkout is disabled pending final pricing approval.",
      });
    }

    const catalog = parseTradeSubscriptionPriceCatalog(
      process.env.CONTRACTOR_TRADE_STRIPE_PRICE_IDS,
    );
    const categories = [];
    for (const [categoryName, priceId] of Object.entries(catalog)) {
      const category = resolveTradeSubscriptionCategory(categoryName);
      if (!category) continue;
      const price = await stripe.prices.retrieve(priceId);
      if (
        !price.active ||
        price.type !== "recurring" ||
        price.recurring?.interval !== "month" ||
        price.unit_amount === null ||
        price.unit_amount <= 0
      ) {
        throw new Error(`Stripe Price for ${category} must be active and monthly.`);
      }
      categories.push({
        category,
        monthlyAmountCents: price.unit_amount,
        currency: price.currency,
      });
    }
    return NextResponse.json({
      eligible: true,
      enabled: categories.length > 0,
      trialDays,
      subscribedCategories,
      categories,
      ...(!categories.length
        ? { message: "No trade subscription prices are configured." }
        : {}),
    });
  } catch (error) {
    console.error("Could not load new contractor subscription catalog:", error);
    return NextResponse.json(
      { error: "Unable to load current trade subscription pricing." },
      { status: 500 },
    );
  }
}
