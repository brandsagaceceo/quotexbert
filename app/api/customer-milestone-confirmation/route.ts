import { NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json-body";
import {
  arePrivateMilestoneConfirmationsEnabled,
  getPrivateMilestoneConfirmationLinkEpoch,
  hashPrivateMilestoneToken,
} from "@/lib/contractor-crm/milestone-confirmation";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const invalid = () => NextResponse.json({ error: "This confirmation link is invalid, expired or no longer current." }, { status: 410, headers });

export async function POST(request: Request) {
  try {
    if (!arePrivateMilestoneConfirmationsEnabled())
      return NextResponse.json({ error: "Customer milestone confirmations are unavailable." }, { status: 503, headers });
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? ""))
      return NextResponse.json({ error: "Invalid confirmation request." }, { status: 415, headers });
    const body = await readBoundedJson(request, 4096);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return NextResponse.json({ error: "Invalid confirmation request." }, { status: 400, headers });
    const input = body as Record<string, unknown>;
    if ((input.action !== "preview" && input.action !== "confirm") || typeof input.token !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(input.token))
      return NextResponse.json({ error: "Invalid confirmation request." }, { status: 400, headers });
    const linkEpoch = getPrivateMilestoneConfirmationLinkEpoch();
    if (!linkEpoch) return invalid();
    const tokenHash = hashPrivateMilestoneToken(input.token);
    const confirmation = await prisma.contractorPrivateMilestoneConfirmation.findUnique({
      where: { tokenHash }, select: { milestoneId: true, contractorId: true, customerId: true, milestoneVersion: true,
        linkEpoch: true,
        projectVersion: true, customerVersion: true, expiresAt: true, confirmedAt: true },
    });
    if (!confirmation || confirmation.linkEpoch !== linkEpoch || confirmation.confirmedAt || confirmation.expiresAt <= new Date()) return invalid();
    const milestoneWhere = { id: confirmation.milestoneId, status: "completed", updatedAt: confirmation.milestoneVersion,
      project: { homeownerId: null, updatedAt: confirmation.projectVersion, privateCustomer: {
        id: confirmation.customerId, updatedAt: confirmation.customerVersion, contractorId: confirmation.contractorId,
        contractor: { role: "contractor", isActive: true },
      } } };
    if (input.action === "preview") {
      const milestone = await prisma.savedProjectMilestone.findFirst({
        where: milestoneWhere, select: { title: true, plannedDate: true },
      });
      if (!milestone) return invalid();
      return NextResponse.json({ milestone }, { headers });
    }
    const result = await prisma.contractorPrivateMilestoneConfirmation.updateMany({
      where: { tokenHash, milestoneId: confirmation.milestoneId, confirmedAt: null, expiresAt: { gt: new Date() },
        linkEpoch,
        milestoneVersion: confirmation.milestoneVersion, projectVersion: confirmation.projectVersion,
        customerVersion: confirmation.customerVersion, contractorId: confirmation.contractorId, customerId: confirmation.customerId,
        milestone: milestoneWhere },
      data: { confirmedAt: new Date(), tokenHash: null },
    });
    if (result.count !== 1) return invalid();
    return NextResponse.json({ confirmed: true }, { headers });
  } catch (error) {
    console.error("[PRIVATE MILESTONE CONFIRMATION] Processing failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to process the confirmation. Contact the contractor separately." }, { status: 500, headers });
  }
}
