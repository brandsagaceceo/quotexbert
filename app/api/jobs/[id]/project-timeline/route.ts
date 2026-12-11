import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getJobProjectParticipant, currentJobWhere, projectHeaders } from "@/lib/job-project-participants";
import { prisma } from "@/lib/prisma";
import { areProjectMilestonesEnabled } from "@/lib/saved-project-milestones";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

async function authorize(id: string) {
  if (!areProjectMilestonesEnabled() || process.env.JOB_PROJECT_TIMELINE_LINK_ENABLED !== "true")
    return { response: NextResponse.json({ error: "Job project timelines are not enabled." }, { status: 503, headers: projectHeaders }) };
  const actor = await getJobProjectParticipant(id);
  if (actor.response) return actor;
  if (actor.role !== "homeowner")
    return { response: NextResponse.json({ error: "Only the homeowner can organize this job." }, { status: 403, headers: projectHeaders }) };
  if (actor.job.savedProject && actor.job.savedProject.homeownerId !== actor.userId)
    return { response: NextResponse.json({ error: "The linked project cannot be used." }, { status: 409, headers: projectHeaders }) };
  return actor;
}

export async function GET(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    return NextResponse.json({ projectId: actor.job.savedProject?.id || null }, { headers: projectHeaders });
  } catch (error) {
    console.error("[JOB PROJECT TIMELINE] Load failed", error);
    return NextResponse.json({ error: "Unable to load the job timeline." }, { status: 500, headers: projectHeaders });
  }
}

export async function POST(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    if (actor.job.savedProject)
      return NextResponse.json({ projectId: actor.job.savedProject.id }, { headers: projectHeaders });
    const jobWhere = { ...currentJobWhere(actor), savedProject: { is: null } };
    const project = await prisma.$transaction(async (tx) => {
      const job = await tx.lead.findFirst({
        where: jobWhere,
        select: { title: true, description: true, category: true, budget: true, city: true, province: true, zipCode: true },
      });
      if (!job) return null;
      return tx.savedProject.create({
        data: { ...job, status: "posted", homeownerId: actor.userId, postedAsLeadId: id },
        select: { id: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!project) return NextResponse.json({ error: "The job changed. Reload and try again." }, { status: 409, headers: projectHeaders });
    return NextResponse.json({ projectId: project.id }, { status: 201, headers: projectHeaders });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code))
      return NextResponse.json({ error: "The job changed or already has a project. Reload and try again." }, { status: 409, headers: projectHeaders });
    console.error("[JOB PROJECT TIMELINE] Create failed", error);
    return NextResponse.json({ error: "Unable to prepare the job timeline." }, { status: 500, headers: projectHeaders });
  }
}
