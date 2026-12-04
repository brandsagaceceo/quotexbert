import { NextResponse } from "next/server";
import { getContractorRewardConfiguration } from "@/lib/contractor-rewards";
import { isBillingFeatureEnabled } from "@/lib/billing-feature-flags";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

function isPositiveInteger(value: string | undefined) {
  return value !== undefined && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
}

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

    const configuration = getContractorRewardConfiguration();
    const enabled = isBillingFeatureEnabled("CONTRACTOR_REWARDS") &&
      configuration.enabled;
    const responseRewardsEnabled =
      enabled &&
      isPositiveInteger(process.env.CONTRACTOR_FAST_RESPONSE_LIMIT_MINUTES) &&
      isPositiveInteger(process.env.CONTRACTOR_TIMELY_QUOTE_LIMIT_HOURS);

    return NextResponse.json({
      enabled,
      message: enabled
        ? undefined
        : "Rewards are disabled until reward values and limits are approved.",
      claimable: enabled
        ? {
            dailyActivity: configuration.credits.daily_activity ?? null,
            completeProfile: configuration.credits.complete_profile ?? null,
          }
        : null,
      automatic: enabled
        ? {
            fastResponse:
              responseRewardsEnabled
                ? configuration.credits.fast_response ?? null
                : null,
            timelyQuote:
              responseRewardsEnabled
                ? configuration.credits.timely_quote ?? null
                : null,
            homeownerConfirmedCompletion:
              configuration.credits.homeowner_confirmed_completion ?? null,
          }
        : null,
    });
  } catch (error) {
    console.error("Contractor reward settings request failed:", error);
    return NextResponse.json(
      { error: "Unable to load contractor reward settings." },
      { status: 500 },
    );
  }
}
