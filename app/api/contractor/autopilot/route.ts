import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { OPENAI_MODELS } from "@/lib/openai-client";
import {
  DEFAULT_AUTO_PILOT_SETTINGS,
  parseContractorCategories,
  parseAutoPilotSettingsPatch,
  type AutoPilotSchedule,
} from "@/lib/contractor-autopilot/policy";
import {
  isContractorAutoPilotDatabaseReady,
  isContractorAutoPilotEnabled,
} from "@/lib/contractor-autopilot/flags";
import { getAiCreditMeterConfig } from "@/lib/ai-credit-meter";
import { areJobAppointmentsEnabled } from "@/lib/job-appointments/flags";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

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

export async function GET() {
  const actorResult = await getActiveContractor();
  if ("response" in actorResult) return actorResult.response;
  if (!isContractorAutoPilotDatabaseReady()) {
    return NextResponse.json(
      { error: "AutoPilot settings are not available in this environment." },
      { status: 503 },
    );
  }

  try {
    const [settings, profile, recentRuns] = await Promise.all([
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
        where: { contractorId: actorResult.contractor.id },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          conversationId: true,
          status: true,
          handoffReason: true,
          creditsCharged: true,
          createdAt: true,
          conversation: {
            select: {
              job: { select: { title: true } },
            },
          },
        },
      }),
    ]);
    const meterConfig = getAiCreditMeterConfig(
      OPENAI_MODELS.homeownerAssistant,
    );
    return NextResponse.json({
      enabled: isContractorAutoPilotEnabled() && meterConfig !== null,
      consultationOffersAvailable: areJobAppointmentsEnabled(),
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
  if (bodyText.length > 10_000) {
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

  const meterConfig = getAiCreditMeterConfig(OPENAI_MODELS.homeownerAssistant);
  const parsed = parseAutoPilotSettingsPatch(body, {
    daily: meterConfig?.dailyCreditLimit ?? 2_147_483_647,
    monthly: meterConfig?.monthlyCreditLimit ?? 2_147_483_647,
  });
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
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
        },
      });
      const profile = await prisma.contractorProfile.findUnique({
        where: { userId: actorResult.contractor.id },
        select: { companyName: true, categories: true },
      });
      if (
        !(parsed.data.autoReplyEnabled ?? current?.autoReplyEnabled ?? false) ||
        !(parsed.data.businessHours ?? current?.businessHours) ||
        !profile?.companyName.trim() ||
        parseContractorCategories(profile.categories).length === 0
      ) {
        return NextResponse.json(
          {
            error:
              "Add business hours, a company name and at least one service category, then enable automatic replies before turning on AutoPilot.",
          },
          { status: 400 },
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
    const settings = await prisma.contractorAutoPilotSettings.upsert({
      where: { contractorId: actorResult.contractor.id },
      create: {
        contractorId: actorResult.contractor.id,
        ...data,
      },
      update: data,
    });
    return NextResponse.json({
      settings: {
        ...DEFAULT_AUTO_PILOT_SETTINGS,
        ...settings,
        businessHours:
          settings.businessHours ?? DEFAULT_AUTO_PILOT_SETTINGS.businessHours,
      },
    });
  } catch (error) {
    console.error("[CONTRACTOR AUTOPILOT] Failed to save settings", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Failed to save AutoPilot settings." },
      { status: 500 },
    );
  }
}
