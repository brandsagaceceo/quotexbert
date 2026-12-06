import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getLeadPricing } from "@/lib/billing";
import {
  hasClaimableCategoryEntitlement,
  hasLeadCreditUnlock,
} from "@/lib/subscription-access";
import {
  isLeadCreditUnlocksEnabled,
  isUniversalLeadCreditRefundsEnabled,
} from "@/lib/credit-flags";
import {
  postLeadCreditEntry,
  postUniversalCreditEntry,
} from "@/lib/contractor-credits";
import { isGodUser } from "@/lib/god-access";
import { resolveAuthUser } from "@/lib/server-auth";

type UnlockOutcome =
  | { status: "unlocked" | "already_unlocked" | "included" }
  | {
      status: "insufficient_balance";
      leadBalanceCredits: number;
      universalLeadBalanceCredits: number;
    };

function parseAcceptedContractors(value: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

function isEligibleLead(lead: {
  homeownerId: string;
  published: boolean;
  status: string;
  isSeeded: boolean;
}, contractorId: string): boolean {
  return (
    lead.published &&
    !lead.isSeeded &&
    lead.homeownerId !== contractorId &&
    ["open", "claimed", "reviewing"].includes(lead.status)
  );
}

export async function POST(request: Request) {
  const leadLedgerEnabled = isLeadCreditUnlocksEnabled();
  const universalLeadUnlockEnabled =
    isUniversalLeadCreditRefundsEnabled();
  if (!leadLedgerEnabled && !universalLeadUnlockEnabled) {
    return NextResponse.json(
      { success: false, error: "Lead-credit unlocks are not enabled." },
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
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "A valid JSON request body is required." },
        { status: 400 },
      );
    }
    if (
      typeof payload !== "object" ||
      payload === null ||
      Array.isArray(payload)
    ) {
      return NextResponse.json(
        { success: false, error: "A valid JSON request body is required." },
        { status: 400 },
      );
    }
    const body = payload as Record<string, unknown>;
    const leadId = typeof body.leadId === "string" ? body.leadId.trim() : "";
    const action = body.action;
    if (!leadId || (action !== "quote" && action !== "unlock")) {
      return NextResponse.json(
        { success: false, error: "A lead ID and valid action are required." },
        { status: 400 },
      );
    }

    const contractor = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      select: { id: true, email: true, role: true, isActive: true },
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

    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      select: {
        id: true,
        category: true,
        city: true,
        homeownerId: true,
        published: true,
        status: true,
        isSeeded: true,
        acceptedContractors: true,
        maxContractors: true,
      },
    });
    if (!lead || !isEligibleLead(lead, contractor.id)) {
      return NextResponse.json(
        { success: false, error: "This lead is not eligible for an unlock." },
        { status: 404 },
      );
    }

    const leadPriceCents = await getLeadPricing(
      lead.category,
      lead.city || "default",
    );
    if (!Number.isSafeInteger(leadPriceCents) || leadPriceCents <= 0) {
      console.error("[Lead credit unlock] Invalid configured lead price", {
        leadId,
        leadPriceCents,
      });
      return NextResponse.json(
        { success: false, error: "The lead-credit price is not configured correctly." },
        { status: 503 },
      );
    }
    const requiredCredits = leadPriceCents;
    if (action === "unlock" && body.quotedCredits !== requiredCredits) {
      return NextResponse.json(
        {
          success: false,
          error: "The lead-credit price changed. Review the current price before unlocking.",
          requiredCredits,
        },
        { status: 409 },
      );
    }
    const included = isGodUser(contractor.email) ||
      (await prisma.contractorSubscription.findMany({
        where: { contractorId: contractor.id },
        select: {
          category: true,
          status: true,
          canClaimLeads: true,
          currentPeriodEnd: true,
        },
      }).then((subscriptions) =>
        hasClaimableCategoryEntitlement(subscriptions, lead.category),
      ));
    const alreadyUnlocked = included
      ? false
      : await hasLeadCreditUnlock(contractor.id, lead.id);

    if (action === "quote") {
      const [leadWallet, universalWallet] = await Promise.all([
        leadLedgerEnabled
          ? prisma.leadCreditWallet.findUnique({
              where: { contractorId: contractor.id },
              select: { id: true, balanceCredits: true },
            })
          : null,
        universalLeadUnlockEnabled
          ? prisma.universalCreditWallet.findUnique({
              where: { contractorId: contractor.id },
              select: { leadBalanceCredits: true },
            })
          : null,
      ]);
      const sourceBalances = leadWallet
        ? await prisma.leadCreditTransaction.groupBy({
            by: ["source"],
            where: { walletId: leadWallet.id },
            _sum: { creditsDelta: true },
          })
        : [];
      const usableLeadCredits = Math.max(
        0,
        ...sourceBalances.map((entry) => entry._sum.creditsDelta ?? 0),
        universalWallet?.leadBalanceCredits ?? 0,
      );
      return NextResponse.json({
        success: true,
        requiredCredits: included || alreadyUnlocked ? 0 : requiredCredits,
        included,
        alreadyUnlocked,
        leadBalanceCredits: leadWallet?.balanceCredits ?? 0,
        universalLeadBalanceCredits:
          universalWallet?.leadBalanceCredits ?? 0,
        usableLeadCredits,
      });
    }

    const requestId = randomUUID();
    const outcome: UnlockOutcome = await prisma.$transaction(
      async (tx) => {
        const latestLead = await tx.lead.findUnique({
          where: { id: lead.id },
          select: {
            id: true,
            category: true,
            city: true,
            homeownerId: true,
            published: true,
            status: true,
            isSeeded: true,
            acceptedContractors: true,
            maxContractors: true,
          },
        });
        if (
          !latestLead ||
          latestLead.category !== lead.category ||
          latestLead.city !== lead.city ||
          !isEligibleLead(latestLead, contractor.id)
        ) {
          throw new Error("LEAD_NOT_ELIGIBLE_FOR_UNLOCK");
        }
        const acceptedContractors = parseAcceptedContractors(
          latestLead.acceptedContractors,
        );
        if (
          acceptedContractors.includes(contractor.id) ||
          acceptedContractors.length >= latestLead.maxContractors
        ) {
          throw new Error("LEAD_ACCEPTANCE_LIMIT_REACHED");
        }
        const activeAcceptanceCount = await tx.jobAcceptance.count({
          where: {
            leadId: latestLead.id,
            status: { in: ["accepted", "quoted", "selected"] },
          },
        });
        if (activeAcceptanceCount >= latestLead.maxContractors) {
          throw new Error("LEAD_ACCEPTANCE_LIMIT_REACHED");
        }

        const activeContractor = await tx.user.findUnique({
          where: { id: contractor.id },
          select: { role: true, isActive: true },
        });
        if (
          !activeContractor ||
          activeContractor.role !== "contractor" ||
          !activeContractor.isActive
        ) {
          throw new Error("ACTIVE_CONTRACTOR_REQUIRED");
        }

        if (
          isGodUser(contractor.email) ||
          hasClaimableCategoryEntitlement(
            await tx.contractorSubscription.findMany({
              where: { contractorId: contractor.id },
              select: {
                category: true,
                status: true,
                canClaimLeads: true,
                currentPeriodEnd: true,
              },
            }),
            latestLead.category,
          )
        ) {
          return { status: "included" };
        }

        if (await hasLeadCreditUnlock(contractor.id, lead.id, tx)) {
          return { status: "already_unlocked" };
        }

        const idempotencyKey = `lead-unlock:${contractor.id}:${lead.id}:${requestId}`;
        if (leadLedgerEnabled) {
          for (const source of [
            "trial",
            "subscription",
            "legacy",
            "administrative",
          ] as const) {
            const result = await postLeadCreditEntry(
              {
                contractorId: contractor.id,
                kind: "lead_unlock",
                source,
                creditsDelta: -requiredCredits,
                leadId: lead.id,
                idempotencyKey,
                note: `Lead unlock: ${lead.category}`,
              },
              tx,
            );
            if (result.status !== "insufficient_balance") {
              if (result.status === "applied") return { status: "unlocked" };
              if (result.status === "included") return { status: "included" };
              if (result.status === "already_unlocked") {
                return { status: "already_unlocked" };
              }
              throw new Error("UNEXPECTED_LEAD_UNLOCK_RESULT");
            }
          }
        }

        if (universalLeadUnlockEnabled) {
          const result = await postUniversalCreditEntry(
            {
              contractorId: contractor.id,
              kind: "lead_unlock",
              purpose: "lead",
              creditsDelta: -requiredCredits,
              leadId: lead.id,
              idempotencyKey: `universal:${idempotencyKey}`,
              note: `Lead unlock: ${lead.category}`,
            },
            tx,
          );
          if (result.status !== "insufficient_balance") {
            if (result.status === "applied") return { status: "unlocked" };
            if (result.status === "included") return { status: "included" };
            if (result.status === "already_unlocked") {
              return { status: "already_unlocked" };
            }
            throw new Error("UNEXPECTED_UNIVERSAL_UNLOCK_RESULT");
          }
        }

        const [leadWallet, universalWallet] = await Promise.all([
          leadLedgerEnabled
            ? tx.leadCreditWallet.findUnique({
                where: { contractorId: contractor.id },
                select: { balanceCredits: true },
              })
            : null,
          universalLeadUnlockEnabled
            ? tx.universalCreditWallet.findUnique({
                where: { contractorId: contractor.id },
                select: { leadBalanceCredits: true },
              })
            : null,
        ]);
        return {
          status: "insufficient_balance",
          leadBalanceCredits: leadWallet?.balanceCredits ?? 0,
          universalLeadBalanceCredits:
            universalWallet?.leadBalanceCredits ?? 0,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    if (outcome.status === "insufficient_balance") {
      return NextResponse.json(
        {
          success: false,
          error: "There are not enough lead credits to unlock this lead.",
          requiredCredits,
          ...outcome,
        },
        { status: 402 },
      );
    }

    return NextResponse.json({
      success: true,
      ...outcome,
      creditsCharged: outcome.status === "unlocked" ? requiredCredits : 0,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "LEAD_NOT_ELIGIBLE_FOR_UNLOCK"
    ) {
      return NextResponse.json(
        { success: false, error: "This lead is no longer eligible for unlock." },
        { status: 409 },
      );
    }
    if (
      error instanceof Error &&
      error.message === "ACTIVE_CONTRACTOR_REQUIRED"
    ) {
      return NextResponse.json(
        { success: false, error: "An active contractor account is required." },
        { status: 403 },
      );
    }
    if (
      error instanceof Error &&
      error.message === "LEAD_ACCEPTANCE_LIMIT_REACHED"
    ) {
      return NextResponse.json(
        { success: false, error: "This job is no longer accepting contractors." },
        { status: 409 },
      );
    }
    console.error("[Lead credit unlock] Failed:", error);
    return NextResponse.json(
      { success: false, error: "Unable to unlock this lead." },
      { status: 500 },
    );
  }
}
