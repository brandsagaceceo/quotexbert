import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { arePropertyDocumentsEnabled } from "@/lib/homeowner-property-documents";
import { currentJobWhere, getJobProjectParticipant, projectHeaders } from "@/lib/job-project-participants";
import { prisma } from "@/lib/prisma";
import { DocumentConflict } from "@/lib/homeowner-property-document-upload";

export async function authorizeJobProgressPhotos(jobId: string) {
  if (!arePropertyDocumentsEnabled() || process.env.JOB_PROGRESS_PHOTOS_ENABLED !== "true" ||
      process.env.JOB_PROGRESS_PHOTOS_DATABASE_READY !== "true") {
    return { response: NextResponse.json({ error: "Shared progress photos are not enabled." }, { status: 503, headers: projectHeaders }) };
  }
  const actor = await getJobProjectParticipant(jobId);
  if (actor.response) return actor;
  if (!actor.job.savedProject || actor.job.savedProject.homeownerId !== actor.job.homeownerId)
    return { response: NextResponse.json({ error: "Shared project not found." }, { status: 404, headers: projectHeaders }) };
  const projectWhere = { id: actor.job.savedProject.id, homeownerId: actor.job.homeownerId, postedAsLead: currentJobWhere(actor) };
  const project = await prisma.savedProject.findFirst({
    where: projectWhere, select: { propertyLink: { select: { propertyId: true } } },
  });
  if (!project?.propertyLink)
    return { response: NextResponse.json({ error: "The homeowner must link this project to a property first." }, { status: 404, headers: projectHeaders }) };
  const propertyId = project.propertyLink.propertyId;
  const documentWhere = {
    propertyId, state: "active", kind: { in: ["before_photo", "progress_photo", "after_photo"] },
    contentType: { in: ["image/jpeg", "image/png", "image/webp"] },
    property: { homeownerId: actor.job.homeownerId, homeowner: { isActive: true } },
    project: { ...projectWhere, propertyLink: { propertyId } },
  };
  return { ...actor, propertyId, projectWhere, documentWhere };
}

export function selectedProgressPhotoId(body: unknown): string | null {
  const value = body && typeof body === "object" && "documentId" in body ? body.documentId : null;
  return typeof value === "string" && value.length > 0 && value.length <= 200 ? value : null;
}

export function currentUploadConsent(actor: Exclude<Awaited<ReturnType<typeof authorizeJobProgressPhotos>>, { response: NextResponse }>) {
  return { jobId: actor.job.id, jobVersion: actor.job.updatedAt, contractorId: actor.contractorId };
}

export async function lockUploadConsent(tx: Prisma.TransactionClient, consent: { jobId: string; jobVersion: Date; contractorId: string }) {
  const rows = await tx.$queryRaw<{ jobId: string }[]>`
    SELECT "jobId" FROM "job_progress_photo_upload_consents"
    WHERE "jobId" = ${consent.jobId} AND "jobVersion" = ${consent.jobVersion}
      AND "contractorId" = ${consent.contractorId}
    FOR UPDATE
  `;
  if (!rows.length) throw new DocumentConflict();
}
