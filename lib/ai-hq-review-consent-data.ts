import { randomUUID } from "node:crypto";
import {
  AI_HQ_REVIEW_CONSENT_SCOPE,
  AI_HQ_REVIEW_CONSENT_VERSION,
} from "@/lib/ai-hq-review-consent";
import { getAiHqReviewRegion } from "@/lib/ai-hq-review-region";

export function isAiHqReviewConsentEnabled(): boolean {
  return process.env.AI_HQ_REVIEW_CONSENT_ENABLED === "true";
}

export { getAiHqReviewRegion };

export function createAiHqReviewConsentData(consented: boolean) {
  if (!consented) return {};
  if (!isAiHqReviewConsentEnabled()) {
    throw new Error("AI HQ review consent is not enabled.");
  }

  return {
    aiHqSubmissionId: randomUUID(),
    aiHqReviewConsentScope: AI_HQ_REVIEW_CONSENT_SCOPE,
    aiHqReviewConsentVersion: AI_HQ_REVIEW_CONSENT_VERSION,
    aiHqReviewConsentAt: new Date(),
  };
}
