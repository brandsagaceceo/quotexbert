import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import {
  isAdminCreditAdjustmentsEnabled,
  isAiPrepaidCreditsEnabled,
  isLeadCreditsEnabled,
  isUniversalCreditsEnabled,
} from "@/lib/credit-flags";
import { postAiCreditEntry, postLeadCreditEntry } from "@/lib/contractor-credits";

export const dynamic = "force-dynamic";

const sources = ["legacy", "subscription", "trial", "administrative"] as const;
type Source = (typeof sources)[number];

function isSource(value: unknown): value is Source {
  return typeof value === "string" && sources.some((source) => source === value);
}

export async function GET(request: Request) {
  if (!(await resolveSeoAdmin())) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }
  if (!isAdminCreditAdjustmentsEnabled()) {
    return NextResponse.json({ error: "Credit adjustments are not enabled." }, { status: 503 });
  }
  const contractorId = new URL(request.url).searchParams.get("contractorId")?.trim();
  if (!contractorId || contractorId.length > 128) {
    return NextResponse.json({ error: "A contractor ID is required." }, { status: 400 });
  }
  try {
    const contractor = await prisma.user.findUnique({
      where: { id: contractorId },
      select: { id: true, email: true, name: true, role: true, isActive: true },
    });
    if (!contractor || contractor.role !== "contractor") {
      return NextResponse.json({ error: "Contractor not found." }, { status: 404 });
    }
    const [lead, ai, universal] = await Promise.all([
      prisma.leadCreditWallet.findUnique({
        where: { contractorId },
        select: {
          balanceCredits: true,
          entries: {
            where: { kind: "adjustment", metadata: { path: ["origin"], equals: "admin" } },
            orderBy: { createdAt: "desc" },
            take: 20,
            select: { id: true, source: true, creditsDelta: true, note: true, metadata: true, createdAt: true },
          },
        },
      }),
      prisma.aiCreditWallet.findUnique({
        where: { contractorId },
        select: {
          balanceCredits: true,
          entries: {
            where: { kind: "adjustment", metadata: { path: ["origin"], equals: "admin" } },
            orderBy: { createdAt: "desc" },
            take: 20,
            select: { id: true, source: true, creditsDelta: true, note: true, metadata: true, createdAt: true },
          },
        },
      }),
      isUniversalCreditsEnabled()
        ? prisma.universalCreditWallet.findUnique({
            where: { contractorId },
            select: { leadBalanceCredits: true, aiBalanceCredits: true },
          })
        : Promise.resolve(null),
    ]);
    return NextResponse.json({
      contractor,
      lead: lead ?? { balanceCredits: 0, entries: [] },
      ai: ai ?? { balanceCredits: 0, entries: [] },
      universal: isUniversalCreditsEnabled()
        ? universal ?? { leadBalanceCredits: 0, aiBalanceCredits: 0 }
        : null,
      leadEnabled: isLeadCreditsEnabled(),
      aiEnabled: isAiPrepaidCreditsEnabled(),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[Admin credit adjustments] Unable to load balances", error);
    return NextResponse.json({ error: "Unable to load credit balances." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const admin = await resolveSeoAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Admin access required.", code: "ADMIN_REQUIRED" }, { status: 403 });
  }
  if (!isAdminCreditAdjustmentsEnabled()) {
    return NextResponse.json({ error: "Credit adjustments are not enabled.", code: "FEATURE_DISABLED" }, { status: 503 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body.", code: "VALIDATION_FAILED" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body.", code: "VALIDATION_FAILED" }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  const contractorId = typeof input.contractorId === "string" ? input.contractorId.trim() : "";
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  const requestId = typeof input.requestId === "string" ? input.requestId.toLowerCase() : "";
  const creditType = input.creditType;
  const creditsDelta = input.creditsDelta;
  const source = input.source;
  if (
    !contractorId || contractorId.length > 128 ||
    (creditType !== "lead" && creditType !== "ai") ||
    typeof creditsDelta !== "number" || !Number.isSafeInteger(creditsDelta) ||
    creditsDelta === 0 || Math.abs(creditsDelta) > 2_147_483_647 ||
    !isSource(source) ||
    (creditsDelta > 0 && source !== "administrative") ||
    !reason || reason.length > 1000 ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId)
  ) {
    return NextResponse.json({ error: "Provide a valid contractor, credit type, amount, source, reason and request ID.", code: "VALIDATION_FAILED" }, { status: 400 });
  }
  if ((creditType === "lead" && !isLeadCreditsEnabled()) ||
      (creditType === "ai" && !isAiPrepaidCreditsEnabled())) {
    return NextResponse.json({ error: "This credit ledger is not enabled.", code: "FEATURE_DISABLED" }, { status: 503 });
  }

  const idempotencyKey = `admin-credit-adjustment:${requestId}`;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const contractor = await tx.user.findUnique({
        where: { id: contractorId },
        select: { role: true, isActive: true },
      });
      if (!contractor || contractor.role !== "contractor" || !contractor.isActive) {
        return { error: "An active contractor is required.", code: "CONTRACTOR_UNAVAILABLE", status: 404 } as const;
      }
      const [leadEntry, aiEntry] = await Promise.all([
        tx.leadCreditTransaction.findUnique({
          where: { idempotencyKey },
          select: { kind: true, source: true, creditsDelta: true, note: true, metadata: true, wallet: { select: { contractorId: true } } },
        }),
        tx.aiCreditTransaction.findUnique({
          where: { idempotencyKey },
          select: { kind: true, source: true, creditsDelta: true, note: true, metadata: true, wallet: { select: { contractorId: true } } },
        }),
      ]);
      const prior = leadEntry ?? aiEntry;
      if (prior) {
        const metadata = prior.metadata;
        if (
          Boolean(leadEntry) === Boolean(aiEntry) ||
          (creditType === "lead") !== Boolean(leadEntry) ||
          prior.wallet.contractorId !== contractorId || prior.kind !== "adjustment" ||
          prior.source !== source || prior.creditsDelta !== creditsDelta || prior.note !== reason ||
          !metadata || typeof metadata !== "object" || Array.isArray(metadata) ||
          metadata.origin !== "admin" || metadata.adminId !== admin.id
        ) {
          return { error: "This request ID was already used for a different adjustment. Check the history before starting another.", code: "REQUEST_ID_CONFLICT", status: 409 } as const;
        }
        return { status: "already_applied" } as const;
      }
      if (creditsDelta < 0) {
        const wallet = creditType === "lead"
          ? await tx.leadCreditWallet.findUnique({ where: { contractorId }, select: { id: true } })
          : await tx.aiCreditWallet.findUnique({ where: { contractorId }, select: { id: true } });
        if (!wallet) {
          return { error: "The selected source does not have enough credits.", code: "INSUFFICIENT_CREDITS", status: 409 } as const;
        }
      }
      const entry = {
        contractorId,
        kind: "adjustment" as const,
        source,
        creditsDelta,
        idempotencyKey,
        note: reason,
        metadata: { origin: "admin", adminId: admin.id, requestId },
      };
      const adjustment = creditType === "lead"
        ? await postLeadCreditEntry(entry, tx)
        : await postAiCreditEntry(entry, tx);
      if (adjustment.status === "insufficient_balance") {
        return { error: "The selected source does not have enough credits.", code: "INSUFFICIENT_CREDITS", status: 409 } as const;
      }
      if (adjustment.status !== "applied") {
        return { error: "The adjustment could not be completed. Retry with the same request ID.", status: 409 } as const;
      }
      return { status: "applied" } as const;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if ("error" in result && typeof result.status === "number") {
      return NextResponse.json({ error: result.error, code: "code" in result ? result.code : undefined }, { status: result.status });
    }
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === "P2002" || error.code === "P2034")) {
      return NextResponse.json({ error: "Concurrent adjustment; retry with the same request ID." }, { status: 409 });
    }
    console.error("[Admin credit adjustments] Unable to apply adjustment", error);
    return NextResponse.json({ error: "Unable to apply credit adjustment." }, { status: 500 });
  }
}
