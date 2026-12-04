import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeAiHqRelayRequest } from "@/lib/ai-hq-relay-request";
import { AI_HQ_REVIEW_CONSENT_SCOPE } from "@/lib/ai-hq-review-consent";
import { redactAiHqProjectText } from "@/lib/ai-hq-project-text";
import { getAiHqReviewRegion } from "@/lib/ai-hq-review-region";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const authorizationError = await authorizeAiHqRelayRequest(request, "");
  if (authorizationError) return authorizationError;

  const limitValue = request.nextUrl.searchParams.get("limit");
  const limit = limitValue === null ? 25 : Number(limitValue);
  const cursor = request.nextUrl.searchParams.get("cursor");
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    (cursor !== null && !/^[A-Za-z0-9_-]{1,64}$/.test(cursor))
  ) {
    return NextResponse.json(
      { error: "Invalid relay pagination" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const records = await prisma.lead.findMany({
      where: {
        aiHqSubmissionId: { not: null },
        aiHqReviewConsentScope: AI_HQ_REVIEW_CONSENT_SCOPE,
        aiHqReviewConsentVersion: { not: null },
        aiHqReviewConsentAt: { not: null },
        aiHqDeliveredAt: null,
      },
      select: {
        id: true,
        aiHqSubmissionId: true,
        title: true,
        description: true,
        category: true,
        city: true,
        province: true,
        createdAt: true,
        aiHqReviewConsentScope: true,
        aiHqReviewConsentVersion: true,
        aiHqReviewConsentAt: true,
        homeowner: { select: { name: true, displayName: true } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const hasMore = records.length > limit;
    const page = hasMore ? records.slice(0, limit) : records;
    const last = page.at(-1);
    return NextResponse.json(
      {
        submissions: page.flatMap((record) => {
          const serviceRegion = getAiHqReviewRegion(record.city, record.province);
          if (!serviceRegion) return [];
          return [{
            submissionId: record.aiHqSubmissionId,
            title: redactAiHqProjectText(record.title, [
              record.homeowner.name,
              record.homeowner.displayName,
            ]),
            description: redactAiHqProjectText(record.description, [
              record.homeowner.name,
              record.homeowner.displayName,
            ]),
            category: record.category,
            serviceRegion,
            submittedAt: record.createdAt.toISOString(),
            consentScope: record.aiHqReviewConsentScope,
            consentVersion: record.aiHqReviewConsentVersion,
            consentConfirmedAt: record.aiHqReviewConsentAt?.toISOString() ?? null,
          }];
        }),
        nextCursor: hasMore ? last?.id ?? null : null,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("AI HQ relay could not read consented submissions", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Unable to retrieve submissions" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
