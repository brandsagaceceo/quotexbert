import { Prisma } from "@prisma/client";
import { isBillingFeatureEnabled } from "@/lib/billing-feature-flags";
import { grantLeadCreditsInTransaction } from "@/lib/lead-credit-wallet";

export type ContractorRewardType =
  | "daily_activity"
  | "complete_profile"
  | "fast_response"
  | "timely_quote"
  | "homeowner_confirmed_completion";

export class ContractorRewardError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ContractorRewardError";
  }
}

function parsePositiveInteger(value: string | undefined, setting: string) {
  if (value === undefined || !/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > 2_147_483_647) {
    throw new Error(`${setting} is outside the supported range.`);
  }
  return parsed;
}

export function getContractorRewardConfiguration() {
  if (!isBillingFeatureEnabled("CONTRACTOR_REWARDS")) {
    return { enabled: false, credits: {} as Partial<Record<ContractorRewardType, number>> };
  }
  const raw = process.env.CONTRACTOR_REWARD_CREDITS_JSON;
  if (!raw?.trim()) {
    return { enabled: false, credits: {} as Partial<Record<ContractorRewardType, number>> };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("CONTRACTOR_REWARD_CREDITS_JSON must contain valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("CONTRACTOR_REWARD_CREDITS_JSON must be a JSON object.");
  }

  const types = new Set<ContractorRewardType>([
    "daily_activity",
    "complete_profile",
    "fast_response",
    "timely_quote",
    "homeowner_confirmed_completion",
  ]);
  const credits: Partial<Record<ContractorRewardType, number>> = {};
  for (const [type, amount] of Object.entries(parsed)) {
    if (!types.has(type as ContractorRewardType)) {
      throw new Error(`Unknown contractor reward type: ${type}.`);
    }
    if (
      typeof amount !== "number" ||
      !Number.isSafeInteger(amount) ||
      amount <= 0
    ) {
      throw new Error(`Reward credits for ${type} must be a positive integer.`);
    }
    credits[type as ContractorRewardType] = amount;
  }

  const grantCap = parsePositiveInteger(
    process.env.MAX_CONTRACTOR_REWARD_CREDITS_PER_GRANT,
    "MAX_CONTRACTOR_REWARD_CREDITS_PER_GRANT",
  );
  const complete =
    grantCap !== null &&
    Object.keys(credits).length > 0 &&
    Object.values(credits).every((amount) => amount !== undefined && amount <= grantCap);
  return { enabled: complete, credits };
}

function utcDayKey(now: Date) {
  return now.toISOString().slice(0, 10);
}

export async function grantContractorRewardInTransaction(
  transaction: Prisma.TransactionClient,
  input: {
    contractorId: string;
    type: ContractorRewardType;
    referenceId?: string;
    now?: Date;
  },
) {
  const configuration = getContractorRewardConfiguration();
  if (!configuration.enabled) {
    return { applied: false, disabled: true, creditsAwarded: 0 };
  }
  const amount = configuration.credits[input.type];
  if (!amount) {
    return { applied: false, disabled: true, creditsAwarded: 0 };
  }

  const contractor = await transaction.user.findUnique({
    where: { id: input.contractorId },
    select: { id: true, role: true, isActive: true },
  });
  if (
    !contractor ||
    contractor.role !== "contractor" ||
    !contractor.isActive
  ) {
    throw new ContractorRewardError("An active contractor account is required.", 403);
  }

  const now = input.now ?? new Date();
  let referenceId = input.referenceId ?? null;
  let eligible = false;
  switch (input.type) {
    case "daily_activity":
      referenceId = utcDayKey(now);
      eligible = true;
      break;
    case "complete_profile": {
      const profile = await transaction.contractorProfile.findUnique({
        where: { userId: contractor.id },
        select: {
          companyName: true,
          trade: true,
          bio: true,
          city: true,
          phone: true,
          profilePhoto: true,
        },
      });
      if (!profile) {
        throw new ContractorRewardError("Complete your contractor profile first.", 409);
      }
      eligible = [
        profile.companyName,
        profile.trade,
        profile.bio,
        profile.city,
        profile.phone,
        profile.profilePhoto,
      ].every((value) => typeof value === "string" && value.trim().length > 0);
      if (!eligible) {
        throw new ContractorRewardError(
          "Add your company, trade, bio, city, phone, and profile photo before claiming this reward.",
          409,
        );
      }
      referenceId = "profile";
      break;
    }
    case "fast_response": {
      const limitMinutes = parsePositiveInteger(
        process.env.CONTRACTOR_FAST_RESPONSE_LIMIT_MINUTES,
        "CONTRACTOR_FAST_RESPONSE_LIMIT_MINUTES",
      );
      if (!limitMinutes || !input.referenceId) {
        return { applied: false, disabled: true, creditsAwarded: 0 };
      }
      const lead = await transaction.lead.findUnique({
        where: { id: input.referenceId },
        select: {
          id: true,
          createdAt: true,
          published: true,
          isSeeded: true,
          homeownerId: true,
        },
      });
      const acceptance = await transaction.jobAcceptance.findUnique({
        where: {
          leadId_contractorId: {
            leadId: input.referenceId,
            contractorId: contractor.id,
          },
        },
        select: { status: true, createdAt: true },
      });
      eligible = Boolean(
        lead &&
          lead.published &&
          !lead.isSeeded &&
          lead.homeownerId !== contractor.id &&
          acceptance &&
          ["accepted", "quoted", "selected"].includes(acceptance.status) &&
          acceptance.createdAt >= lead.createdAt &&
          acceptance.createdAt.getTime() - lead.createdAt.getTime() <=
            limitMinutes * 60_000,
      );
      break;
    }
    case "timely_quote": {
      const limitHours = parsePositiveInteger(
        process.env.CONTRACTOR_TIMELY_QUOTE_LIMIT_HOURS,
        "CONTRACTOR_TIMELY_QUOTE_LIMIT_HOURS",
      );
      if (!limitHours || !input.referenceId) {
        return { applied: false, disabled: true, creditsAwarded: 0 };
      }
      const quote = await transaction.quote.findUnique({
        where: { id: input.referenceId },
        select: {
          id: true,
          contractorId: true,
          jobId: true,
          status: true,
          sentAt: true,
          job: {
            select: {
              createdAt: true,
              published: true,
              isSeeded: true,
              homeownerId: true,
            },
          },
        },
      });
      const acceptance = quote
        ? await transaction.jobAcceptance.findUnique({
            where: {
              leadId_contractorId: {
                leadId: quote.jobId,
                contractorId: contractor.id,
              },
            },
            select: { createdAt: true },
          })
        : null;
      eligible = Boolean(
        quote &&
          quote.contractorId === contractor.id &&
          quote.status === "sent" &&
          quote.sentAt &&
          quote.job.published &&
          !quote.job.isSeeded &&
          quote.job.homeownerId !== contractor.id &&
          acceptance &&
          quote.sentAt >= acceptance.createdAt &&
          quote.sentAt.getTime() - acceptance.createdAt.getTime() <=
            limitHours * 3_600_000,
      );
      if (!eligible) return { applied: false, disabled: false, creditsAwarded: 0 };
      referenceId = quote?.jobId ?? input.referenceId;
      break;
    }
    case "homeowner_confirmed_completion": {
      if (!input.referenceId) {
        return { applied: false, disabled: false, creditsAwarded: 0 };
      }
      const lead = await transaction.lead.findUnique({
        where: { id: input.referenceId },
        select: {
          id: true,
          status: true,
          isSeeded: true,
          homeownerConfirmedAt: true,
          contractorId: true,
          acceptedById: true,
        },
      });
      eligible = Boolean(
        lead &&
          lead.status === "completed" &&
          !lead.isSeeded &&
          lead.homeownerConfirmedAt &&
          (lead.acceptedById ?? lead.contractorId) === contractor.id,
      );
      break;
    }
  }

  if (!eligible || !referenceId) {
    return { applied: false, disabled: false, creditsAwarded: 0 };
  }

  const idempotencyKey = `contractor_reward:${input.type}:${contractor.id}:${referenceId}`;
  const result = await grantLeadCreditsInTransaction(transaction, {
    contractorId: contractor.id,
    bucket: "promotional",
    amount,
    reason: "reward_grant",
    idempotencyKey,
    referenceId,
    metadata: {
      rewardType: input.type,
      awardedAt: now.toISOString(),
    } satisfies Prisma.InputJsonObject,
  });
  return {
    applied: result.applied,
    disabled: false,
    creditsAwarded: result.applied ? amount : 0,
  };
}

export function isContractorRewardError(
  error: unknown,
): error is ContractorRewardError {
  return error instanceof ContractorRewardError;
}
