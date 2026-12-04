import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authorizeAiHqRelayRequest } from "@/lib/ai-hq-relay-request";
import { AI_HQ_REVIEW_CONSENT_SCOPE } from "@/lib/ai-hq-review-consent";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const acknowledgementSchema = z.object({
  submissionId: z.string().uuid(),
}).strict();

export async function POST(request: Request) {
  const body = await request.text();
  if (body.length > 1024) {
    return NextResponse.json(
      { error: "Invalid acknowledgement" },
      { status: 413, headers: { "Cache-Control": "no-store" } },
    );
  }

  const authorizationError = await authorizeAiHqRelayRequest(request, body);
  if (authorizationError) return authorizationError;

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json(
      { error: "Invalid acknowledgement" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const parsed = acknowledgementSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid acknowledgement" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const submission = await prisma.lead.findUnique({
      where: { aiHqSubmissionId: parsed.data.submissionId },
      select: {
        id: true,
        aiHqReviewConsentScope: true,
        aiHqReviewConsentAt: true,
        aiHqDeliveredAt: true,
      },
    });
    if (
      !submission ||
      submission.aiHqReviewConsentScope !== AI_HQ_REVIEW_CONSENT_SCOPE ||
      !submission.aiHqReviewConsentAt
    ) {
      return NextResponse.json(
        { error: "Submission not found" },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (!submission.aiHqDeliveredAt) {
      await prisma.lead.updateMany({
        where: {
          id: submission.id,
          aiHqReviewConsentScope: AI_HQ_REVIEW_CONSENT_SCOPE,
          aiHqReviewConsentAt: { not: null },
          aiHqDeliveredAt: null,
        },
        data: { aiHqDeliveredAt: new Date() },
      });
    }

    return NextResponse.json(
      { acknowledged: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("AI HQ relay could not acknowledge a submission", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Unable to acknowledge submission" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
