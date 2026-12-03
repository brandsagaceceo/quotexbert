import { NextResponse } from "next/server";
import { isBillingFeatureEnabled } from "@/lib/billing-feature-flags";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { parseLeadCreditPackageCatalog } from "@/lib/lead-credit-packages";
import { getLeadCreditWalletSnapshot } from "@/lib/lead-credit-wallet";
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

    const actor = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      select: { id: true, role: true, isActive: true },
    });
    if (!actor || actor.role !== "contractor" || !actor.isActive) {
      return NextResponse.json(
        { error: "Active contractor access is required." },
        { status: 403 },
      );
    }

    const wallet = await getLeadCreditWalletSnapshot(actor.id);
    const purchasesEnabled = isBillingFeatureEnabled("LEAD_CREDIT_PURCHASES");
    let purchaseOptions: {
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
        const catalog = parseLeadCreditPackageCatalog(
          process.env.LEAD_CREDIT_PACKAGES_JSON,
        );
        const packages = [];
        for (const pack of Object.values(catalog)) {
          const price = await stripe.prices.retrieve(pack.priceId);
          if (
            !price.active ||
            price.type !== "one_time" ||
            price.unit_amount === null ||
            price.unit_amount <= 0
          ) {
            throw new Error(
              `Credit package ${pack.id} must use an active one-time Stripe Price.`,
            );
          }
          packages.push({
            id: pack.id,
            credits: pack.credits,
            amountCents: price.unit_amount,
            currency: price.currency,
          });
        }
        purchaseOptions = {
          enabled: packages.length > 0,
          packages,
          ...(packages.length === 0
            ? { message: "No credit packages are configured." }
            : {}),
        };
      } catch (error) {
        console.error("Could not load configured lead-credit prices:", error);
        purchaseOptions = {
          enabled: false,
          packages: [],
          message: "Credit purchases are not configured.",
        };
      }
    } else {
      purchaseOptions.message = "Credit purchases are currently disabled.";
    }

    return NextResponse.json({ wallet, purchaseOptions });
  } catch (error) {
    console.error("Contractor credit wallet request failed:", error);
    return NextResponse.json(
      { error: "Unable to load the contractor credit wallet." },
      { status: 500 },
    );
  }
}
