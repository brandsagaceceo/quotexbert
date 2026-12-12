import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getAutoPilotModel } from "@/lib/contractor-autopilot/model";
import {
  DEFAULT_AUTO_PILOT_SETTINGS,
  getAutoPilotBudgetBlockReason,
  isValidAutoPilotTimeZone,
  parseAutoPilotSchedule,
  parseContractorCategories,
  parseAutoPilotSettingsPatch,
  type AutoPilotSchedule,
} from "@/lib/contractor-autopilot/policy";
import {
  isContractorAutoPilotDatabaseReady,
  isContractorAutoPilotEnabled,
  isContractorMaterialRatesEnabled,
} from "@/lib/contractor-autopilot/flags";
import {
  parseContractorMaterialRates,
  type ContractorMaterialRateInput,
} from "@/lib/contractor-autopilot/material-rates";
import { isAutoPilotEstimateQueueEnabled } from "@/lib/contractor-autopilot/estimate-queue";
import {
  getAiCreditMeterConfig,
  getContractorAiCreditSummary,
} from "@/lib/ai-credit-meter";
import { isUniversalAiCreditFallbackEnabled } from "@/lib/credit-flags";
import { areJobAppointmentsEnabled } from "@/lib/job-appointments/flags";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type AutoPilotCreditStatus = {
  availableCredits: number;
  dailyRemainingCredits: number;
  monthlyRemainingCredits: number;
  canEnable: boolean;
  reason: string | null;
};

async function getAutoPilotCreditStatus(input: {
  contractorId: string;
  settings: {
    autoReplyEnabled: boolean;
    allowUniversalCreditFallback: boolean;
    dailyCreditLimit: number | null;
    monthlyCreditLimit: number | null;
  };
  profile: { companyName: string; categories: string | null } | null;
  meterConfig: ReturnType<typeof getAiCreditMeterConfig>;
}): Promise<AutoPilotCreditStatus | null> {
  if (!input.meterConfig) return null;

  const fallbackEnabled =
    input.settings.allowUniversalCreditFallback &&
    isUniversalAiCreditFallbackEnabled();
  const [aiWallet, universalWallet, summary] = await Promise.all([
    prisma.aiCreditWallet.findUnique({
      where: { contractorId: input.contractorId },
      select: { balanceCredits: true },
    }),
    fallbackEnabled
      ? prisma.universalCreditWallet.findUnique({
          where: { contractorId: input.contractorId },
          select: { aiBalanceCredits: true },
        })
      : null,
    getContractorAiCreditSummary(input.contractorId, {
      ...input.meterConfig,
      dailyCreditLimit: Math.min(
        input.meterConfig.dailyCreditLimit,
        input.settings.dailyCreditLimit ?? input.meterConfig.dailyCreditLimit,
      ),
      monthlyCreditLimit: Math.min(
        input.meterConfig.monthlyCreditLimit,
        input.settings.monthlyCreditLimit ??
          input.meterConfig.monthlyCreditLimit,
      ),
    }),
  ]);
  const availableCredits =
    (aiWallet?.balanceCredits ?? 0) + (universalWallet?.aiBalanceCredits ?? 0);
  const dailyRemainingCredits = Math.max(
    0,
    summary.dailyCreditLimit - summary.dailySpentCredits,
  );
  const monthlyRemainingCredits = Math.max(
    0,
    summary.monthlyCreditLimit - summary.monthlySpentCredits,
  );
  const hasProfile =
    Boolean(input.profile?.companyName.trim()) &&
    typeof input.profile?.categories === "string" &&
    parseContractorCategories(input.profile.categories).length > 0;
  const budgetBlockReason = getAutoPilotBudgetBlockReason({
    availableCredits,
    dailyRemainingCredits,
    monthlyRemainingCredits,
  });
  const reason = !hasProfile
    ? "Complete your company profile and select at least one service category."
    : budgetBlockReason === "credits"
      ? "AutoPilot needs eligible AI credits before it can be enabled."
      : budgetBlockReason
        ? "Your AI spending limit has been reached for this period."
        : null;

  return {
    availableCredits,
    dailyRemainingCredits,
    monthlyRemainingCredits,
    canEnable: reason === null,
    reason,
  };
}

function scheduleToJson(schedule: AutoPilotSchedule): Prisma.InputJsonObject {
  return {
    monday: {
      enabled: schedule.monday.enabled,
      start: schedule.monday.start,
      end: schedule.monday.end,
    },
    tuesday: {
      enabled: schedule.tuesday.enabled,
      start: schedule.tuesday.start,
      end: schedule.tuesday.end,
    },
    wednesday: {
      enabled: schedule.wednesday.enabled,
      start: schedule.wednesday.start,
      end: schedule.wednesday.end,
    },
    thursday: {
      enabled: schedule.thursday.enabled,
      start: schedule.thursday.start,
      end: schedule.thursday.end,
    },
    friday: {
      enabled: schedule.friday.enabled,
      start: schedule.friday.start,
      end: schedule.friday.end,
    },
    saturday: {
      enabled: schedule.saturday.enabled,
      start: schedule.saturday.start,
      end: schedule.saturday.end,
    },
    sunday: {
      enabled: schedule.sunday.enabled,
      start: schedule.sunday.start,
      end: schedule.sunday.end,
    },
  };
}

async function getActiveContractor() {
  const authResult = await resolveAuthUser();
  if ("error" in authResult) {
    return {
      response: NextResponse.json(
        { error: authResult.error },
        { status: authResult.status },
      ),
    };
  }
  const contractor = await prisma.user.findUnique({
    where: { id: authResult.user.dbUserId },
    select: { id: true, role: true, isActive: true },
  });
  if (!contractor || contractor.role !== "contractor" || !contractor.isActive) {
    return {
      response: NextResponse.json(
        { error: "An active contractor account is required." },
        { status: 403 },
      ),
    };
  }
  return { contractor };
}

export async function GET(request: NextRequest) {
  const actorResult = await getActiveContractor();
  if ("response" in actorResult) return actorResult.response;
  if (!isContractorAutoPilotDatabaseReady()) {
    return NextResponse.json(
      { error: "AutoPilot settings are not available in this environment." },
      { status: 503 },
    );
  }

  try {
    const conversationId = request.nextUrl.searchParams.get("conversationId");
    if (conversationId && conversationId.length > 200) {
      return NextResponse.json(
        { error: "Invalid conversation." },
        { status: 400 },
      );
    }
    const materialRatesAvailable = isContractorMaterialRatesEnabled();
    const [settings, profile, recentRuns, materialRates] = await Promise.all([
      prisma.contractorAutoPilotSettings.findUnique({
        where: { contractorId: actorResult.contractor.id },
      }),
      prisma.contractorProfile.findUnique({
        where: { userId: actorResult.contractor.id },
        select: {
          companyName: true,
          trade: true,
          city: true,
          serviceRadiusKm: true,
          categories: true,
        },
      }),
      prisma.contractorAutoPilotRun.findMany({
        where: {
          contractorId: actorResult.contractor.id,
          ...(conversationId ? { conversationId } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          conversationId: true,
          status: true,
          handoffReason: true,
          draftContent: true,
          creditsCharged: true,
          createdAt: true,
          conversation: {
            select: {
              job: { select: { title: true } },
            },
          },
        },
      }),
      materialRatesAvailable
        ? prisma.contractorAutoPilotMaterialRate.findMany({
            where: { contractorId: actorResult.contractor.id },
            orderBy: [{ label: "asc" }, { unit: "asc" }],
            select: { id: true, label: true, unit: true, unitPriceCents: true },
          })
        : Promise.resolve([]),
    ]);
    const meterConfig = getAiCreditMeterConfig(
      getAutoPilotModel(),
    );
    const effectiveSettings = {
      ...DEFAULT_AUTO_PILOT_SETTINGS,
      ...settings,
    };
    const creditStatus =
      isContractorAutoPilotEnabled() && meterConfig
        ? await getAutoPilotCreditStatus({
            contractorId: actorResult.contractor.id,
            settings: effectiveSettings,
            profile,
            meterConfig,
          })
        : null;
    return NextResponse.json({
      enabled: isContractorAutoPilotEnabled() && meterConfig !== null,
      materialRatesAvailable,
      materialRates,
      creditStatus,
      consultationOffersAvailable: areJobAppointmentsEnabled(),
      estimateApprovalsAvailable: isAutoPilotEstimateQueueEnabled(),
      meteringConfigured: meterConfig !== null,
      maximumDailyCreditLimit: meterConfig?.dailyCreditLimit ?? null,
      maximumMonthlyCreditLimit: meterConfig?.monthlyCreditLimit ?? null,
      serviceProfile: profile
        ? {
            companyName: profile.companyName,
            trade: profile.trade,
            city: profile.city,
            serviceRadiusKm: profile.serviceRadiusKm,
            categories: parseContractorCategories(profile.categories),
          }
        : null,
      recentActivity: recentRuns.map((run) => ({
        id: run.id,
        conversationId: run.conversationId,
        jobTitle: run.conversation.job.title,
        status: run.status,
        handoffReason: run.handoffReason,
        draftContent: run.draftContent,
        creditsCharged: run.creditsCharged,
        createdAt: run.createdAt,
      })),
      settings: {
        ...DEFAULT_AUTO_PILOT_SETTINGS,
        ...settings,
        businessHours:
          settings?.businessHours ?? DEFAULT_AUTO_PILOT_SETTINGS.businessHours,
      },
    });
  } catch (error) {
    console.error("[CONTRACTOR AUTOPILOT] Failed to load settings", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Failed to load AutoPilot settings." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  const actorResult = await getActiveContractor();
  if ("response" in actorResult) return actorResult.response;
  if (!isContractorAutoPilotDatabaseReady()) {
    return NextResponse.json(
      { error: "AutoPilot settings are not available in this environment." },
      { status: 503 },
    );
  }

  const bodyText = await request.text();
  if (bodyText.length > 20_000) {
    return NextResponse.json(
      { error: "Settings request is too large." },
      { status: 413 },
    );
  }
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return NextResponse.json(
      { error: "Invalid settings request." },
      { status: 400 },
    );
  }

  const meterConfig = getAiCreditMeterConfig(getAutoPilotModel());
  const parsed = parseAutoPilotSettingsPatch(body, {
    daily: meterConfig?.dailyCreditLimit ?? 2_147_483_647,
    monthly: meterConfig?.monthlyCreditLimit ?? 2_147_483_647,
  });
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const bodyRecord =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  const hasMaterialRates = Boolean(
    bodyRecord &&
      Object.prototype.hasOwnProperty.call(bodyRecord, "materialRates"),
  );
  let materialRates: ContractorMaterialRateInput[] | null = null;
  if (hasMaterialRates) {
    if (!isContractorMaterialRatesEnabled()) {
      return NextResponse.json(
        { error: "Contractor material pricing is not enabled in this environment." },
        { status: 503 },
      );
    }
    const parsedRates = parseContractorMaterialRates(bodyRecord?.materialRates);
    if ("error" in parsedRates) {
      return NextResponse.json({ error: parsedRates.error }, { status: 400 });
    }
    materialRates = parsedRates.rates;
  }
  if (parsed.data.preliminaryQuoteDraftsEnabled === true && !isAutoPilotEstimateQueueEnabled()) {
    return NextResponse.json(
      {
        error:
          "AutoPilot estimate approval requests are not enabled in this environment.",
      },
      { status: 409 },
    );
  }

  try {
    if (parsed.data.enabled === true) {
      if (!isContractorAutoPilotEnabled() || !meterConfig) {
        return NextResponse.json(
          {
            error:
              "AutoPilot cannot be enabled until its approved AI-credit and database configuration is ready.",
          },
          { status: 409 },
        );
      }
      const current = await prisma.contractorAutoPilotSettings.findUnique({
        where: { contractorId: actorResult.contractor.id },
        select: {
          autoReplyEnabled: true,
          businessHours: true,
          timeZone: true,
          dailyCreditLimit: true,
          monthlyCreditLimit: true,
          allowUniversalCreditFallback: true,
        },
      });
      const profile = await prisma.contractorProfile.findUnique({
        where: { userId: actorResult.contractor.id },
        select: { companyName: true, categories: true },
      });
      const effectiveBusinessHours =
        parsed.data.businessHours ?? current?.businessHours;
      const effectiveTimeZone =
        parsed.data.timeZone ?? current?.timeZone ?? "America/Toronto";
      if (
        !parseAutoPilotSchedule(effectiveBusinessHours) ||
        !isValidAutoPilotTimeZone(effectiveTimeZone) ||
        !profile?.companyName.trim() ||
        parseContractorCategories(profile.categories).length === 0
      ) {
        return NextResponse.json(
          {
            error:
              "Add business hours, a company name and at least one service category before enabling AutoPilot.",
          },
          { status: 400 },
        );
      }
      const creditStatus = await getAutoPilotCreditStatus({
        contractorId: actorResult.contractor.id,
        settings: {
          autoReplyEnabled:
            parsed.data.autoReplyEnabled ?? current?.autoReplyEnabled ?? false,
          allowUniversalCreditFallback:
            parsed.data.allowUniversalCreditFallback ??
            current?.allowUniversalCreditFallback ??
            false,
          dailyCreditLimit:
            "dailyCreditLimit" in parsed.data
              ? (parsed.data.dailyCreditLimit ?? null)
              : (current?.dailyCreditLimit ?? null),
          monthlyCreditLimit:
            "monthlyCreditLimit" in parsed.data
              ? (parsed.data.monthlyCreditLimit ?? null)
              : (current?.monthlyCreditLimit ?? null),
        },
        profile,
        meterConfig,
      });
      if (!creditStatus?.canEnable) {
        return NextResponse.json(
          {
            error:
              creditStatus?.reason ??
              "AutoPilot requires a configured AI credit meter.",
          },
          { status: 409 },
        );
      }
    }

    const { businessHours, ...settingsData } = parsed.data;
    const data = {
      ...settingsData,
      ...(businessHours
        ? { businessHours: scheduleToJson(businessHours) }
        : {}),
    };
    const saveSettings = (tx: Prisma.TransactionClient) =>
      tx.contractorAutoPilotSettings.upsert({
        where: { contractorId: actorResult.contractor.id },
        create: {
          contractorId: actorResult.contractor.id,
          ...data,
        },
        update: {
          ...data,
          settingsRevision: { increment: 1 },
        },
      });
    let settings: Awaited<
      ReturnType<typeof prisma.contractorAutoPilotSettings.upsert>
    >;
    const ratesToSave = materialRates;
    if (ratesToSave) {
      settings = await prisma.$transaction(
        async (tx) => {
          const existing = await tx.contractorAutoPilotMaterialRate.findMany({
            where: { contractorId: actorResult.contractor.id },
            select: { id: true },
          });
          const existingIds = new Set(existing.map((rate) => rate.id));
          if (
            ratesToSave.some(
              (rate) => rate.id !== undefined && !existingIds.has(rate.id),
            )
          ) {
            throw new Error("MATERIAL_RATE_OWNERSHIP_CHANGED");
          }
          await tx.contractorAutoPilotMaterialRate.deleteMany({
            where: { contractorId: actorResult.contractor.id },
          });
          for (const rate of ratesToSave) {
            const rateData = {
              label: rate.label,
              unit: rate.unit,
              unitPriceCents: rate.unitPriceCents,
            };
            await tx.contractorAutoPilotMaterialRate.create({
              data: {
                ...(rate.id ? { id: rate.id } : {}),
                contractorId: actorResult.contractor.id,
                ...rateData,
              },
            });
          }
          return saveSettings(tx);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } else {
      settings = await prisma.contractorAutoPilotSettings.upsert({
        where: { contractorId: actorResult.contractor.id },
        create: {
          contractorId: actorResult.contractor.id,
          ...data,
        },
        update: {
          ...data,
          settingsRevision: { increment: 1 },
        },
      });
    }
    return NextResponse.json({
      settings: {
        ...DEFAULT_AUTO_PILOT_SETTINGS,
        ...settings,
        businessHours:
          settings.businessHours ?? DEFAULT_AUTO_PILOT_SETTINGS.businessHours,
      },
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "MATERIAL_RATE_OWNERSHIP_CHANGED"
    ) {
      return NextResponse.json(
        { error: "A material rate changed ownership; refresh and try again." },
        { status: 409 },
      );
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2002" || error.code === "P2034")
    ) {
      return NextResponse.json(
        { error: "Material rates changed while saving. Refresh and try again." },
        { status: 409 },
      );
    }
    console.error("[CONTRACTOR AUTOPILOT] Failed to save settings", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Failed to save AutoPilot settings." },
      { status: 500 },
    );
  }
}
