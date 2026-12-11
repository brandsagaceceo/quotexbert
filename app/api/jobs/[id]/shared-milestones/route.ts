import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { prisma } from "@/lib/prisma";
import { areSharedProjectMilestonesEnabled } from "@/lib/shared-project-milestones";
import { activeProjectStatuses, currentJobWhere, getJobProjectParticipant, projectHeaders } from "@/lib/job-project-participants";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
const headers = projectHeaders;
const writableStatuses = activeProjectStatuses;

async function authorize(jobId: string) {
  if (!areSharedProjectMilestonesEnabled())
    return { response: NextResponse.json({ error: "Shared milestones are not enabled." }, { status: 503, headers }) };
  const actor = await getJobProjectParticipant(jobId);
  if (actor.response) return actor;
  if (!actor.job.savedProject || actor.job.savedProject.homeownerId !== actor.job.homeownerId)
    return { response: NextResponse.json({ error: "Shared project not found." }, { status: 404, headers }) };
  const projectWhere = {
    id: actor.job.savedProject.id, homeownerId: actor.job.homeownerId, postedAsLead: currentJobWhere(actor),
  };
  return { ...actor, projectWhere };
}

function milestoneId(body: unknown): string | null {
  const value = body && typeof body === "object" && "milestoneId" in body ? body.milestoneId : null;
  return typeof value === "string" && value.length > 0 && value.length <= 200 ? value : null;
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    const where = { jobId: id, contractorId: actor.contractorId, jobVersion: actor.job.updatedAt,
      milestone: { project: actor.projectWhere } };
    const cursor = new URL(request.url).searchParams.get("cursor");
    if (cursor && (cursor.length > 200 || !await prisma.savedProjectMilestoneShare.findFirst({ where: { ...where, milestoneId: cursor }, select: { milestoneId: true } })))
      return NextResponse.json({ error: "Invalid milestone cursor." }, { status: 400, headers });
    const shares = await prisma.savedProjectMilestoneShare.findMany({
      where,
      select: {
        milestone: { select: { id: true, title: true, notes: true, plannedDate: true, status: true, updatedAt: true } },
        homeownerConfirmedVersion: true, contractorConfirmedVersion: true,
        homeownerConfirmedAt: true, contractorConfirmedAt: true,
      },
      orderBy: [{ createdAt: "asc" }, { milestoneId: "asc" }],
      take: 101, ...(cursor ? { cursor: { milestoneId: cursor }, skip: 1 } : {}),
    });
    const milestones = shares.slice(0, 100).map((share) => ({
      ...share.milestone,
      homeownerConfirmed: share.milestone.status === "completed" &&
        share.homeownerConfirmedVersion?.getTime() === share.milestone.updatedAt.getTime(),
      contractorConfirmed: share.milestone.status === "completed" &&
        share.contractorConfirmedVersion?.getTime() === share.milestone.updatedAt.getTime(),
      homeownerConfirmedAt: share.homeownerConfirmedVersion?.getTime() === share.milestone.updatedAt.getTime() ? share.homeownerConfirmedAt : null,
      contractorConfirmedAt: share.contractorConfirmedVersion?.getTime() === share.milestone.updatedAt.getTime() ? share.contractorConfirmedAt : null,
    }));
    return NextResponse.json({ role: actor.role, canChange: writableStatuses.includes(actor.job.status), milestones,
      nextCursor: shares.length > 100 ? shares[99]?.milestone.id : null }, { headers });
  } catch (error) {
    console.error("[SHARED MILESTONES] Load failed", error);
    return NextResponse.json({ error: "Unable to load shared milestones." }, { status: 500, headers });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    if (actor.role !== "homeowner" || !writableStatuses.includes(actor.job.status))
      return NextResponse.json({ error: "Only the homeowner can share an active project's milestones." }, { status: 403, headers });
    const body = await readBoundedJson(request);
    const selectedId = milestoneId(body);
    if (!selectedId) return NextResponse.json({ error: "Choose a milestone." }, { status: 400, headers });
    const milestoneWhere = { id: selectedId, project: actor.projectWhere };
    const milestone = await prisma.savedProjectMilestone.findFirst({ where: milestoneWhere, select: { id: true } });
    if (!milestone) return NextResponse.json({ error: "Milestone not found." }, { status: 404, headers });
    const shareData = { jobId: id, jobVersion: actor.job.updatedAt, contractorId: actor.contractorId,
      homeownerConfirmedVersion: null, homeownerConfirmedAt: null, contractorConfirmedVersion: null, contractorConfirmedAt: null };
    await prisma.savedProjectMilestoneShare.upsert({
      where: { milestoneId: selectedId, milestone: { project: actor.projectWhere } },
      create: { ...shareData, milestone: { connect: milestoneWhere } },
      update: shareData,
    });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code))
      return NextResponse.json({ error: "The project changed. Reload and review it." }, { status: 409, headers });
    console.error("[SHARED MILESTONES] Share failed", error);
    return NextResponse.json({ error: "Unable to share milestone." }, { status: 500, headers });
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    if (!writableStatuses.includes(actor.job.status)) return NextResponse.json({ error: "This job is read only." }, { status: 409, headers });
    const body = await readBoundedJson(request);
    const selectedId = milestoneId(body);
    const version = body && typeof body === "object" && "version" in body ? body.version : null;
    if (!selectedId || typeof version !== "string" || Number.isNaN(Date.parse(version)) || new Date(version).toISOString() !== version)
      return NextResponse.json({ error: "Reload the milestone before confirming." }, { status: 400, headers });
    const expected = new Date(version);
    const result = await prisma.savedProjectMilestoneShare.updateMany({
      where: { milestoneId: selectedId, jobId: id, contractorId: actor.contractorId, jobVersion: actor.job.updatedAt,
        milestone: { status: "completed", updatedAt: expected, project: actor.projectWhere } },
      data: actor.role === "homeowner" ? { homeownerConfirmedVersion: expected, homeownerConfirmedAt: new Date() } :
        { contractorConfirmedVersion: expected, contractorConfirmedAt: new Date() },
    });
    if (result.count !== 1) return NextResponse.json({ error: "The milestone or assignment changed. Reload and review it." }, { status: 409, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error("[SHARED MILESTONES] Confirmation failed", error);
    return NextResponse.json({ error: "Unable to confirm milestone." }, { status: 500, headers });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    if (actor.role !== "homeowner") return NextResponse.json({ error: "Only the homeowner can stop sharing." }, { status: 403, headers });
    const selectedId = milestoneId(await readBoundedJson(request));
    if (!selectedId) return NextResponse.json({ error: "Choose a milestone." }, { status: 400, headers });
    const result = await prisma.savedProjectMilestoneShare.deleteMany({
      where: { milestoneId: selectedId, jobId: id, milestone: { project: actor.projectWhere } },
    });
    if (result.count !== 1) return NextResponse.json({ error: "Shared milestone not found." }, { status: 404, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error("[SHARED MILESTONES] Unshare failed", error);
    return NextResponse.json({ error: "Unable to stop sharing milestone." }, { status: 500, headers });
  }
}
