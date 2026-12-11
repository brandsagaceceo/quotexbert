import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { resolveHomeownerIdentity } from "@/lib/homeowner-auth";
import { getCrmContractor } from "@/lib/contractor-crm/server";
import { prisma } from "@/lib/prisma";
import { areContractorProjectMilestonesEnabled, areProjectMilestonesEnabled, parseMilestone } from "@/lib/saved-project-milestones";
import { readBoundedJson } from "@/lib/bounded-json-body";
import {
  arePrivateMilestoneConfirmationsEnabled,
  getPrivateMilestoneConfirmationLinkEpoch,
} from "@/lib/contractor-crm/milestone-confirmation";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store" };

async function authorize(id: string, request: Request) {
  const scope = new URL(request.url).searchParams.get("scope");
  if (scope !== null && scope !== "contractor")
    return { response: NextResponse.json({ error: "Invalid project scope." }, { status: 400, headers }) };
  if (scope === "contractor") {
    if (!areContractorProjectMilestonesEnabled())
      return { response: NextResponse.json({ error: "Private contractor project timelines are not enabled." }, { status: 503, headers }) };
    const actor = await getCrmContractor();
    if ("response" in actor && actor.response) return { response: actor.response };
    const where = { id, homeownerId: null, privateCustomer: { contractorId: actor.contractorId } };
    const project = await prisma.savedProject.findFirst({ where, select: { id: true } });
    if (!project) return { response: NextResponse.json({ error: "Project not found." }, { status: 404, headers }) };
    return { where };
  }
  if (!areProjectMilestonesEnabled()) return { response: NextResponse.json({ error: "Project timelines are not enabled." }, { status: 503, headers }) };
  const identity = await resolveHomeownerIdentity();
  if (!identity.success) return { response: NextResponse.json({ error: identity.error }, { status: identity.status, headers }) };
  const where = { id, homeownerId: { in: identity.homeownerIds } };
  const project = await prisma.savedProject.findFirst({ where, select: { id: true } });
  if (!project) return { response: NextResponse.json({ error: "Project not found." }, { status: 404, headers }) };
  return { where };
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id, request);
    if (actor.response) return actor.response;
    const cursor = new URL(request.url).searchParams.get("cursor");
    if (cursor && (cursor.length > 200 || !await prisma.savedProjectMilestone.findFirst({
      where: { id: cursor, project: actor.where }, select: { id: true },
    }))) return NextResponse.json({ error: "Invalid timeline cursor." }, { status: 400, headers });
    const milestones = await prisma.savedProjectMilestone.findMany({
      where: { project: actor.where },
      orderBy: [{ plannedDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      take: 101, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const visible = milestones.slice(0, 100);
    const privateConfirmationEnabled = new URL(request.url).searchParams.get("scope") === "contractor" && arePrivateMilestoneConfirmationsEnabled();
    const confirmations = privateConfirmationEnabled ? await prisma.contractorPrivateMilestoneConfirmation.findMany({
      where: { milestoneId: { in: visible.map((item) => item.id) }, milestone: { project: actor.where } },
      select: { milestoneId: true, milestoneVersion: true, projectVersion: true, customerVersion: true, linkEpoch: true, contractorId: true,
        customerId: true, tokenHash: true, expiresAt: true, confirmedAt: true,
        milestone: { select: { updatedAt: true, status: true, project: { select: { updatedAt: true,
          privateCustomer: { select: { id: true, updatedAt: true, contractorId: true } } } } } } },
    }) : [];
    const currentEpoch = getPrivateMilestoneConfirmationLinkEpoch();
    const result = visible.map((milestone) => {
      const entry = confirmations.find((item) => item.milestoneId === milestone.id &&
        item.milestone.status === "completed" && item.milestone.updatedAt.getTime() === item.milestoneVersion.getTime() &&
        item.milestone.project.updatedAt.getTime() === item.projectVersion.getTime() &&
        item.milestone.project.privateCustomer?.id === item.customerId &&
        item.milestone.project.privateCustomer?.contractorId === item.contractorId &&
        item.milestone.project.privateCustomer?.updatedAt.getTime() === item.customerVersion.getTime());
      return { ...milestone, customerConfirmedAt: entry?.confirmedAt ?? null,
        customerConfirmationPending: Boolean(entry?.linkEpoch === currentEpoch && entry.tokenHash && entry.expiresAt > new Date()) };
    });
    return NextResponse.json({ milestones: result, privateConfirmationEnabled, nextCursor: milestones.length > 100 ? visible[visible.length - 1]?.id : null }, { headers });
  } catch (error) {
    console.error("[PROJECT MILESTONES] Load failed", error);
    return NextResponse.json({ error: "Unable to load project timeline." }, { status: 500, headers });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id, request);
    if (actor.response) return actor.response;
    const input = parseMilestone(await readBoundedJson(request));
    if (!input) return NextResponse.json({ error: "Check the milestone details." }, { status: 400, headers });
    const milestone = await prisma.savedProjectMilestone.create({
      data: { ...input, project: { connect: actor.where } },
    });
    return NextResponse.json({ milestone }, { status: 201, headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025")
      return NextResponse.json({ error: "Project not found." }, { status: 404, headers });
    console.error("[PROJECT MILESTONES] Create failed", error);
    return NextResponse.json({ error: "Unable to save milestone." }, { status: 500, headers });
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id, request);
    if (actor.response) return actor.response;
    const body = await readBoundedJson(request);
    const input = parseMilestone(body);
    const milestoneId = body && typeof body === "object" && "id" in body ? body.id : null;
    if (!input || typeof milestoneId !== "string" || !milestoneId || milestoneId.length > 200)
      return NextResponse.json({ error: "Check the milestone details." }, { status: 400, headers });
    const current = await prisma.savedProjectMilestone.findFirst({
      where: { id: milestoneId, project: actor.where }, select: { updatedAt: true },
    });
    if (!current) return NextResponse.json({ error: "Milestone not found." }, { status: 404, headers });
    const updatedAt = new Date(Math.max(Date.now(), current.updatedAt.getTime() + 1));
    const result = await prisma.savedProjectMilestone.updateMany({
      where: { id: milestoneId, project: actor.where, updatedAt: current.updatedAt },
      data: { ...input, updatedAt },
    });
    if (result.count !== 1) return NextResponse.json({ error: "Milestone changed. Reload and review it." }, { status: 409, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error("[PROJECT MILESTONES] Update failed", error);
    return NextResponse.json({ error: "Unable to update milestone." }, { status: 500, headers });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id, request);
    if (actor.response) return actor.response;
    const body = await readBoundedJson(request);
    const milestoneId = body && typeof body === "object" && "id" in body ? body.id : null;
    if (typeof milestoneId !== "string" || !milestoneId || milestoneId.length > 200)
      return NextResponse.json({ error: "Choose a milestone." }, { status: 400, headers });
    const result = await prisma.savedProjectMilestone.deleteMany({ where: { id: milestoneId, project: actor.where } });
    if (result.count !== 1) return NextResponse.json({ error: "Milestone not found." }, { status: 404, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error("[PROJECT MILESTONES] Delete failed", error);
    return NextResponse.json({ error: "Unable to delete milestone." }, { status: 500, headers });
  }
}
