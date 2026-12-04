import { NextResponse } from "next/server";
import { isBillingFeatureEnabled } from "@/lib/billing-feature-flags";
import {
  getAiCreditWalletSnapshot,
  getAiUsageConfiguration,
  parseAiCreditPackageCatalog,
} from "@/lib/ai-credit-wallet";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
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
    if (
      !contractor ||
      contractor.role !== "contractor" ||
      !contractor.isActive
    ) {
      return NextResponse.json(
        { error: "Active contractor access is required." },
        { status: 403 },
      );
    }

    const wallet = await getAiCreditWalletSnapshot(contractor.id);
    const usage = getAiUsageConfiguration();
    const purchasesEnabled = isBillingFeatureEnabled("AI_CREDIT_PURCHASES");
    const purchaseOptions: {
      enabled: boolean;
      packages: Array<{
        id: string;
        credits: number;
        amountCents: number;
        currency: string;
      }>;
      message?: string;
    } = { enabled: false, packages: [] };

    if (purchasesEnabled) {
      try {
        const catalog = parseAiCreditPackageCatalog();
        for (const pack of Object.values(catalog)) {
          const price = await stripe.prices.retrieve(pack.priceId);
          if (
            !price.active ||
            price.type !== "one_time" ||
            price.unit_amount === null ||
            price.unit_amount <= 0
          ) {
            throw new Error(
              `AI credit package ${pack.id} must use an active one-time Stripe Price.`,
            );
          }
          purchaseOptions.packages.push({
            id: pack.id,
            credits: pack.credits,
            amountCents: price.unit_amount,
            currency: price.currency,
          });
        }
        purchaseOptions.enabled = purchaseOptions.packages.length > 0;
        if (!purchaseOptions.enabled) {
          purchaseOptions.message = "No AI credit packages are configured.";
        }
      } catch (error) {
        console.error("Could not load configured AI credit prices:", error);
        purchaseOptions.message = "AI credit purchases are not configured.";
      }
    } else {
      purchaseOptions.message = "AI credit purchases are currently disabled.";
    }

    return NextResponse.json({
      wallet,
      usage,
      purchaseOptions,
    });
  } catch (error) {
    console.error("Contractor AI credit wallet request failed:", error);
    return NextResponse.json(
      { error: "Unable to load the AI credit wallet." },
      { status: 500 },
    );
  }
}
