import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  isLeadCreditRefundsEnabled,
  isUniversalLeadCreditRefundsDatabaseReady,
  isUniversalLeadCreditRefundsEnabled,
} from "@/lib/credit-flags";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
        { error: "An active contractor account is required" },
        { status: 403 },
      ),
    };
  }
  if (!isLeadCreditRefundsEnabled()) {
    return {
      response: NextResponse.json(
        { error: "Lead-credit refund requests are not enabled." },
        { status: 503 },
      ),
    };
  }
  return { contractor };
}

export async function GET() {
  const result = await getActiveContractor();
  if ("response" in result) return result.response;

  const universalRefundsDatabaseReady =
    isUniversalLeadCreditRefundsDatabaseReady();
  const requests = await prisma.leadCreditRefundRequest.findMany({
    where: { contractorId: result.contractor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      status: true,
      reason: true,
      evidence: true,
      reviewNote: true,
      reviewedAt: true,
      createdAt: true,
      leadCreditTransaction: {
        select: { leadId: true, creditsDelta: true },
      },
      ...(universalRefundsDatabaseReady
        ? {
            universalCreditTransaction: {
              select: { leadId: true, creditsDelta: true },
            },
          }
        : {}),
    },
  });
  return NextResponse.json({ requests });
}

export async function POST(request: Request) {
  const result = await getActiveContractor();
  if ("response" in result) return result.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body" },
      { status: 400 },
    );
  }
  if (!isJsonObject(body)) {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 },
    );
  }

  const leadCreditTransactionId =
    typeof body.leadCreditTransactionId === "string"
      ? body.leadCreditTransactionId.trim()
      : "";
  const universalCreditTransactionId =
    typeof body.universalCreditTransactionId === "string"
      ? body.universalCreditTransactionId.trim()
      : "";
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  const evidence =
    typeof body.evidence === "string" ? body.evidence.trim() : "";
  if (
    Boolean(leadCreditTransactionId) === Boolean(universalCreditTransactionId) ||
    reason.length < 3 ||
    reason.length > 80
  ) {
    return NextResponse.json(
      {
        error:
          "Exactly one lead transaction and a 3-80 character reason are required",
      },
      { status: 400 },
    );
  }
  if (
    universalCreditTransactionId &&
    !isUniversalLeadCreditRefundsEnabled()
  ) {
    return NextResponse.json(
      { error: "Universal lead-credit refund requests are not enabled." },
      { status: 503 },
    );
  }
  if (evidence.length < 20 || evidence.length > 2000) {
    return NextResponse.json(
      { error: "Evidence details must be between 20 and 2,000 characters" },
      { status: 400 },
    );
  }

  try {
    const outcome = await prisma.$transaction(
      async (tx) => {
        const transaction = leadCreditTransactionId
          ? await tx.leadCreditTransaction.findUnique({
              where: { id: leadCreditTransactionId },
              select: {
                id: true,
                kind: true,
                leadId: true,
                creditsDelta: true,
                wallet: { select: { contractorId: true } },
              },
            })
          : await tx.universalCreditTransaction.findUnique({
              where: { id: universalCreditTransactionId },
              select: {
                id: true,
                kind: true,
                purpose: true,
                leadId: true,
                creditsDelta: true,
                wallet: { select: { contractorId: true } },
              },
            });
        if (
          !transaction ||
          transaction.wallet.contractorId !== result.contractor.id ||
          transaction.kind !== "lead_unlock" ||
          transaction.creditsDelta >= 0 ||
          !transaction.leadId ||
          ("purpose" in transaction && transaction.purpose !== "lead")
        ) {
          return {
            error: "No eligible paid lead unlock was found",
            status: 404,
          };
        }

        const existing = await tx.leadCreditRefundRequest.findUnique({
          where: leadCreditTransactionId
            ? { leadCreditTransactionId }
            : { universalCreditTransactionId },
          select: { id: true, status: true },
        });
        if (existing) return { request: existing, duplicate: true };

        const existingRefund = leadCreditTransactionId
          ? await tx.leadCreditTransaction.findUnique({
              where: { refundOfTransactionId: leadCreditTransactionId },
              select: { id: true },
            })
          : await tx.universalCreditTransaction.findUnique({
              where: {
                refundOfTransactionId: universalCreditTransactionId,
              },
              select: { id: true },
            });
        if (existingRefund) {
          return {
            error: "This lead unlock has already been refunded",
            status: 409,
          };
        }

        const created = await tx.leadCreditRefundRequest.create({
          data: {
            contractorId: result.contractor.id,
            leadCreditTransactionId: leadCreditTransactionId || null,
            ...(universalCreditTransactionId
              ? { universalCreditTransactionId }
              : {}),
            reason,
            evidence,
          },
          select: { id: true, status: true },
        });
        return { request: created, duplicate: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    if ("error" in outcome) {
      return NextResponse.json(
        { error: outcome.error },
        { status: outcome.status ?? 409 },
      );
    }
    return NextResponse.json(
      { request: outcome.request },
      { status: outcome.duplicate ? 200 : 201 },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "A refund request already exists for this lead unlock" },
        { status: 409 },
      );
    }
    throw error;
  }
}
