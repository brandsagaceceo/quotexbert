import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { getCrmContractor } from "@/lib/contractor-crm/server";
import {
  arePrivateMilestoneConfirmationsEnabled,
  createPrivateMilestoneToken,
  getPrivateMilestoneConfirmationLinkEpoch,
} from "@/lib/contractor-crm/milestone-confirmation";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function POST(request: Request, { params }: Context) {
  try {
    if (!arePrivateMilestoneConfirmationsEnabled())
      return NextResponse.json({ error: "Customer milestone confirmations are not enabled." }, { status: 503, headers });
    const actor = await getCrmContractor();
    if (actor.response) return actor.response;
    const { id } = await params;
    const body = await readBoundedJson(request);
    const milestoneId = body && typeof body === "object" && "milestoneId" in body ? body.milestoneId : null;
    if (typeof milestoneId !== "string" || !milestoneId || milestoneId.length > 200)
      return NextResponse.json({ error: "Choose a completed milestone." }, { status: 400, headers });
    const linkEpoch = getPrivateMilestoneConfirmationLinkEpoch();
    if (!linkEpoch)
      return NextResponse.json({ error: "Customer milestone confirmations are not configured." }, { status: 503, headers });
    const where = { id: milestoneId, status: "completed", project: {
      id, homeownerId: null, privateCustomer: { contractorId: actor.contractorId, contractor: { isActive: true, role: "contractor" } },
    } };
    const token = createPrivateMilestoneToken();
    const created = await prisma.$transaction(async (tx) => {
      const milestone = await tx.savedProjectMilestone.findFirst({
        where, select: { updatedAt: true, project: { select: { updatedAt: true, privateCustomer: { select: { id: true, updatedAt: true } } } } },
      });
      if (!milestone?.project.privateCustomer) return "missing";
      const customer = milestone.project.privateCustomer;
      const existing = await tx.contractorPrivateMilestoneConfirmation.findUnique({
        where: { milestoneId },
        select: { milestoneVersion: true, projectVersion: true, customerVersion: true, linkEpoch: true,
          tokenHash: true, expiresAt: true, confirmedAt: true },
      });
      const sameVersion = existing !== null && existing.milestoneVersion.getTime() === milestone.updatedAt.getTime() &&
        existing.projectVersion.getTime() === milestone.project.updatedAt.getTime() &&
        existing.customerVersion.getTime() === customer.updatedAt.getTime();
      if (existing && sameVersion && (existing.confirmedAt ||
          (existing.linkEpoch === linkEpoch && existing.tokenHash && existing.expiresAt > new Date())))
        return "already-issued";
      const scoped = { ...where, updatedAt: milestone.updatedAt,
        project: { ...where.project, updatedAt: milestone.project.updatedAt, privateCustomer: {
          ...where.project.privateCustomer, id: customer.id, updatedAt: customer.updatedAt,
        } } };
      const data = { contractorId: actor.contractorId, customerId: customer.id,
        milestoneVersion: milestone.updatedAt, projectVersion: milestone.project.updatedAt,
        customerVersion: customer.updatedAt, linkEpoch, tokenHash: token.tokenHash,
        expiresAt: token.expiresAt, confirmedAt: null };
      await tx.contractorPrivateMilestoneConfirmation.upsert({
        where: { milestoneId, milestone: scoped },
        create: { ...data, milestone: { connect: scoped } }, update: data,
      });
      return "created";
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (created === "missing") return NextResponse.json({ error: "Completed milestone not found." }, { status: 404, headers });
    if (created === "already-issued")
      return NextResponse.json({ error: "A current confirmation link or confirmation already exists. Remove it before creating another." }, { status: 409, headers });
    return NextResponse.json({ token: token.token, expiresAt: token.expiresAt }, { headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code))
      return NextResponse.json({ error: "The project changed. Reload and try again." }, { status: 409, headers });
    console.error("[PRIVATE MILESTONE CONFIRMATION] Link creation failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to prepare the confirmation link." }, { status: 500, headers });
  }

}

export async function DELETE(request: Request, { params }: Context) {
  try {
    if (!arePrivateMilestoneConfirmationsEnabled())
      return NextResponse.json({ error: "Customer milestone confirmations are not enabled." }, { status: 503, headers });
    const actor = await getCrmContractor();
    if (actor.response) return actor.response;
    const { id } = await params;
    const body = await readBoundedJson(request);
    const milestoneId = body && typeof body === "object" && "milestoneId" in body ? body.milestoneId : null;
    if (typeof milestoneId !== "string" || !milestoneId || milestoneId.length > 200)
      return NextResponse.json({ error: "Choose a milestone." }, { status: 400, headers });
    const result = await prisma.contractorPrivateMilestoneConfirmation.deleteMany({
      where: { milestoneId, contractorId: actor.contractorId, milestone: { project: {
        id, homeownerId: null, privateCustomer: { contractorId: actor.contractorId },
      } } },
    });
    if (result.count !== 1) return NextResponse.json({ error: "Confirmation not found." }, { status: 404, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error("[PRIVATE MILESTONE CONFIRMATION] Removal failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to remove the confirmation." }, { status: 500, headers });
  }
}
