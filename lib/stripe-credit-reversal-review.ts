import { prisma } from "@/lib/prisma";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripeId(value: unknown): string | null {
  if (typeof value === "string" && value) return value;
  if (isObject(value) && typeof value.id === "string" && value.id) {
    return value.id;
  }
  return null;
}

export async function recordStripeCreditReversalReview(event: {
  id: string;
  type: string;
  data: { object: unknown };
}): Promise<void> {
  const object = event.data.object;
  if (!event.id || !isObject(object) || !stripeId(object)) {
    throw new Error("STRIPE_REVERSAL_EVENT_INVALID");
  }

  const amount =
    event.type === "charge.refunded" ? object.amount_refunded : object.amount;
  if (
    typeof amount !== "number" ||
    !Number.isSafeInteger(amount) ||
    amount < 0 ||
    typeof object.currency !== "string" ||
    !/^[a-z]{3}$/i.test(object.currency)
  ) {
    throw new Error("STRIPE_REVERSAL_AMOUNT_INVALID");
  }

  const paymentIntentId = stripeId(object.payment_intent);
  const candidates = paymentIntentId
    ? await prisma.universalCreditTransaction.findMany({
        where: {
          kind: "purchase",
          metadata: { path: ["paymentIntentId"], equals: paymentIntentId },
        },
        select: {
          purchaseId: true,
          creditsDelta: true,
          purpose: true,
          source: true,
          wallet: { select: { contractorId: true } },
        },
        take: 101,
      })
    : [];
  const review = {
    kind: "stripe_credit_reversal_review",
    eventType: event.type,
    objectId: stripeId(object),
    chargeId:
      event.type.startsWith("charge.") &&
      !event.type.startsWith("charge.dispute.")
        ? stripeId(object)
        : stripeId(object.charge),
    paymentIntentId,
    status: typeof object.status === "string" ? object.status : null,
    reportedAmountCents: amount,
    currency: object.currency.toLowerCase(),
    amountIsCumulative: event.type === "charge.refunded",
    attribution:
      candidates.length === 0
        ? "unresolved"
        : candidates.length > 100
          ? "too_many_candidates"
          : "candidate_only",
    candidates: candidates.slice(0, 100).map((candidate) => ({
      contractorId: candidate.wallet.contractorId,
      purchaseId: candidate.purchaseId,
      purpose: candidate.purpose,
      source: candidate.source,
      purchasedCredits: candidate.creditsDelta,
    })),
    spentCreditExposure: "unknown",
  };
  const updated = await prisma.stripeWebhookLog.updateMany({
    where: { eventId: event.id, type: event.type, data: null },
    data: {
      data: JSON.stringify(review),
      processed: false,
      error: "STRIPE_CREDIT_REVERSAL_REVIEW_REQUIRED",
    },
  });
  if (updated.count === 0) {
    const existing = await prisma.stripeWebhookLog.findUnique({
      where: { eventId: event.id },
      select: { type: true, data: true },
    });
    if (!existing || existing.type !== event.type || !existing.data) {
      throw new Error("STRIPE_REVERSAL_REVIEW_LOG_MISSING");
    }
    const recorded: unknown = JSON.parse(existing.data);
    if (
      !isObject(recorded) ||
      recorded.kind !== "stripe_credit_reversal_review"
    ) {
      throw new Error("STRIPE_REVERSAL_REVIEW_LOG_CONFLICT");
    }
  }
}

export async function markStripeCreditReversalReviewed(input: {
  eventId: string;
  adminId: string;
  note: string;
}): Promise<"reviewed" | "not_pending"> {
  const log = await prisma.stripeWebhookLog.findUnique({
    where: { eventId: input.eventId },
    select: { data: true, error: true, processed: true },
  });
  if (
    !log?.data ||
    log.error !== "STRIPE_CREDIT_REVERSAL_REVIEW_REQUIRED" ||
    log.processed
  ) {
    return "not_pending";
  }
  const review: unknown = JSON.parse(log.data);
  if (!isObject(review) || review.kind !== "stripe_credit_reversal_review") {
    throw new Error("STRIPE_REVERSAL_REVIEW_LOG_CONFLICT");
  }
  const updated = await prisma.stripeWebhookLog.updateMany({
    where: {
      eventId: input.eventId,
      error: "STRIPE_CREDIT_REVERSAL_REVIEW_REQUIRED",
      processed: false,
      data: log.data,
    },
    data: {
      processed: true,
      error: null,
      data: JSON.stringify({
        ...review,
        reviewedByAdminId: input.adminId,
        reviewedAt: new Date().toISOString(),
        reviewNote: input.note,
      }),
    },
  });
  return updated.count === 1 ? "reviewed" : "not_pending";
}
