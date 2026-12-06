import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  isLeadCreditRefundsEnabled,
  isUniversalLeadCreditRefundsDatabaseReady,
  isUniversalLeadCreditRefundsEnabled,
} from "@/lib/credit-flags";
import {
  postLeadCreditEntry,
  postUniversalCreditEntry,
} from "@/lib/contractor-credits";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

const ADMIN_EMAILS = (
  process.env.ADMIN_EMAILS || "brandsagaceo@gmail.com,quotexbert@gmail.com"
)
  .split(",")
  .map((email) => email.trim().toLowerCase());

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function requireAdmin() {
  const authResult = await resolveAuthUser();
  if ("error" in authResult) return null;

  const user = await prisma.user.findUnique({
    where: { id: authResult.user.dbUserId },
    select: { id: true, email: true },
  });
  if (!user || !ADMIN_EMAILS.includes(user.email.toLowerCase())) return null;
  return user;
}

export async function GET() {
  const admin = await requireAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: "Admin access required" },
      { status: 403 },
    );
  }
  if (!isLeadCreditRefundsEnabled()) {
    return NextResponse.json(
      { error: "Lead-credit refund requests are not enabled." },
      { status: 503 },
    );
  }

  const universalRefundsDatabaseReady =
    isUniversalLeadCreditRefundsDatabaseReady();
  const requests = await prisma.leadCreditRefundRequest.findMany({
    where: { status: "pending" },
    orderBy: [{ status: "asc" }, { createdAt: "asc" }],
    take: 100,
    select: {
      id: true,
      status: true,
      reason: true,
      evidence: true,
      reviewNote: true,
      createdAt: true,
      contractor: { select: { id: true, name: true, email: true } },
      leadCreditTransaction: {
        select: {
          id: true,
          leadId: true,
          creditsDelta: true,
          source: true,
        },
      },
      ...(universalRefundsDatabaseReady
        ? {
            universalCreditTransaction: {
              select: {
                id: true,
                leadId: true,
                creditsDelta: true,
                source: true,
                purpose: true,
              },
            },
          }
        : {}),
    },
  });
  return NextResponse.json({ requests });
}

export async function POST(request: Request) {
  const admin = await requireAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: "Admin access required" },
      { status: 403 },
    );
  }
  if (!isLeadCreditRefundsEnabled()) {
    return NextResponse.json(
      { error: "Lead-credit refund requests are not enabled." },
      { status: 503 },
    );
  }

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

  const requestId =
    typeof body.requestId === "string" ? body.requestId.trim() : "";
  const decision = body.decision;
  const reviewNote =
    typeof body.reviewNote === "string" ? body.reviewNote.trim() : "";
  if (!requestId || (decision !== "approve" && decision !== "reject")) {
    return NextResponse.json(
      { error: "A request ID and approve/reject decision are required" },
      { status: 400 },
    );
  }
  if (reviewNote.length > 1000) {
    return NextResponse.json(
      { error: "Review note is too long" },
      { status: 400 },
    );
  }

  const universalRefundsDatabaseReady =
    isUniversalLeadCreditRefundsDatabaseReady();
  const outcome = await prisma.$transaction(
    async (tx) => {
      const refundRequest = await tx.leadCreditRefundRequest.findUnique({
        where: { id: requestId },
        select: {
          id: true,
          contractorId: true,
          leadCreditTransactionId: true,
          status: true,
          leadCreditTransaction: {
            select: {
              id: true,
              kind: true,
              leadId: true,
              creditsDelta: true,
            },
          },
          ...(universalRefundsDatabaseReady
            ? {
                universalCreditTransactionId: true,
                universalCreditTransaction: {
                  select: {
                    id: true,
                    kind: true,
                    purpose: true,
                    leadId: true,
                    creditsDelta: true,
                  },
                },
              }
            : {}),
        },
      });
      if (!refundRequest)
        return { error: "Refund request not found", status: 404 };
      if (refundRequest.status === "approved" && decision === "approve") {
        return { request: refundRequest, duplicate: true };
      }
      if (refundRequest.status !== "pending") {
        return {
          error: `Refund request is already ${refundRequest.status}`,
          status: 409,
        };
      }

      if (decision === "approve") {
        const leadTransaction = refundRequest.leadCreditTransaction;
        const universalTransaction =
          "universalCreditTransaction" in refundRequest
            ? refundRequest.universalCreditTransaction
            : null;
        if (Boolean(leadTransaction) === Boolean(universalTransaction)) {
          return {
            error: "The refund request must reference exactly one lead unlock",
            status: 409,
          };
        }
        if (
          (leadTransaction &&
            (leadTransaction.kind !== "lead_unlock" ||
              leadTransaction.creditsDelta >= 0 ||
              !leadTransaction.leadId)) ||
          (universalTransaction &&
            (universalTransaction.kind !== "lead_unlock" ||
              universalTransaction.purpose !== "lead" ||
              universalTransaction.creditsDelta >= 0 ||
              !universalTransaction.leadId))
        ) {
          return {
            error: "The refund request does not reference an eligible lead unlock",
            status: 409,
          };
        }

        const creditResult = leadTransaction
          ? await postLeadCreditEntry(
              {
                contractorId: refundRequest.contractorId,
                kind: "refund",
                ...(leadTransaction.leadId
                  ? { leadId: leadTransaction.leadId }
                  : {}),
                refundOfTransactionId: leadTransaction.id,
                creditsDelta: -leadTransaction.creditsDelta,
                idempotencyKey: `lead-credit-refund-review:${refundRequest.id}`,
                note: "Admin-approved lead-credit refund",
                metadata: {
                  refundRequestId: refundRequest.id,
                  reviewedByAdminId: admin.id,
                },
              },
              tx,
            )
          : universalTransaction
            ? isUniversalLeadCreditRefundsEnabled()
              ? await postUniversalCreditEntry(
                  {
                    contractorId: refundRequest.contractorId,
                    kind: "refund",
                    refundOfTransactionId: universalTransaction.id,
                    creditsDelta: -universalTransaction.creditsDelta,
                    idempotencyKey: `universal-lead-credit-refund-review:${refundRequest.id}`,
                    note: "Admin-approved universal lead-credit refund",
                    metadata: {
                      refundRequestId: refundRequest.id,
                      reviewedByAdminId: admin.id,
                    },
                  },
                  tx,
                )
              : null
            : null;
        if (!creditResult) {
          return {
            error: "Universal lead-credit refunds are not enabled.",
            status: 503,
          };
        }
        if (
          creditResult.status !== "applied" &&
          creditResult.status !== "already_refunded"
        ) {
          return {
            error: "Credit restoration could not be completed",
            status: 409,
          };
        }
      }

      const updated = await tx.leadCreditRefundRequest.update({
        where: { id: refundRequest.id },
        data: {
          status: decision === "approve" ? "approved" : "rejected",
          reviewedByAdminId: admin.id,
          reviewNote: reviewNote || null,
          reviewedAt: new Date(),
        },
      });
      return { request: updated, duplicate: false };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  if ("error" in outcome) {
    return NextResponse.json(
      { error: outcome.error },
      { status: outcome.status ?? 409 },
    );
  }
  return NextResponse.json({ request: outcome.request });
}
