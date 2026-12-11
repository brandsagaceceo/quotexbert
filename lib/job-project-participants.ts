import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const projectHeaders = { "Cache-Control": "private, no-store" };
export const activeProjectStatuses = ["assigned", "in_progress", "pending_completion"];

export async function getJobProjectParticipant(jobId: string) {
  const resolved = await resolveAuthUser();
  if ("error" in resolved) return { response: NextResponse.json({ error: resolved.error }, { status: resolved.status, headers: projectHeaders }) };
  const user = await prisma.user.findUnique({ where: { id: resolved.user.dbUserId }, select: { role: true, isActive: true } });
  if (!user?.isActive) return { response: NextResponse.json({ error: "Active account required." }, { status: 403, headers: projectHeaders }) };
  const job = await prisma.lead.findFirst({
    where: { id: jobId, isSeeded: false },
    select: { id: true, homeownerId: true, contractorId: true, acceptedById: true, status: true, updatedAt: true, savedProject: { select: { id: true, homeownerId: true } } },
  });
  const contractorId = job?.acceptedById ?? job?.contractorId;
  if (!job || !contractorId || ![...activeProjectStatuses, "completed"].includes(job.status))
    return { response: NextResponse.json({ error: "Shared project not found." }, { status: 404, headers: projectHeaders }) };
  const role = user.role === "homeowner" && job.homeownerId === resolved.user.dbUserId ? "homeowner" :
    user.role === "contractor" && contractorId === resolved.user.dbUserId ? "contractor" : null;
  if (!role) return { response: NextResponse.json({ error: "Shared project not found." }, { status: 404, headers: projectHeaders }) };
  return { role, job, contractorId, userId: resolved.user.dbUserId };
}

export function currentJobWhere(actor: Exclude<Awaited<ReturnType<typeof getJobProjectParticipant>>, { response: NextResponse }>) {
  return {
    id: actor.job.id, homeownerId: actor.job.homeownerId, isSeeded: false, updatedAt: actor.job.updatedAt,
    OR: [{ acceptedById: actor.contractorId }, { acceptedById: null, contractorId: actor.contractorId }],
  };
}
