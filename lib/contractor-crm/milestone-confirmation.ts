import { createHash, randomBytes } from "node:crypto";
import { areContractorProjectMilestonesEnabled } from "@/lib/saved-project-milestones";

export function arePrivateMilestoneConfirmationsEnabled(): boolean {
  return areContractorProjectMilestonesEnabled() &&
    process.env.CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_ENABLED === "true" &&
    process.env.CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_DATABASE_READY === "true" &&
    process.env.CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_RATE_LIMIT_READY === "true" &&
    getPrivateMilestoneConfirmationLinkEpoch() !== null;
}

export function getPrivateMilestoneConfirmationLinkEpoch(): string | null {
  const epoch = process.env.CONTRACTOR_PRIVATE_MILESTONE_CONFIRMATION_LINK_EPOCH?.trim();
  return epoch && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(epoch)
    ? epoch
    : null;
}

export function createPrivateMilestoneToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashPrivateMilestoneToken(token), expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) };
}

export function hashPrivateMilestoneToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
