import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { isPropertyDocumentReconciliationEnabled } from "@/lib/homeowner-property-document-reconciliation";
import { activeProjectStatuses, currentJobWhere, projectHeaders } from "@/lib/job-project-participants";
import { authorizeJobProgressPhotos, currentUploadConsent } from "@/lib/job-progress-photos";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorizeJobProgressPhotos(id);
    if (actor.response) return actor.response;
    if (process.env.JOB_PROGRESS_PHOTO_CONTRACTOR_UPLOADS_ENABLED !== "true" || !isPropertyDocumentReconciliationEnabled())
      return NextResponse.json({ error: "Contractor photo uploads are not enabled." }, { status: 503, headers: projectHeaders });
    if (actor.role !== "homeowner" || !activeProjectStatuses.includes(actor.job.status))
      return NextResponse.json({ error: "Only the homeowner can permit uploads on an active project." }, { status: 403, headers: projectHeaders });
    const job = { ...currentJobWhere(actor), savedProject: { ...actor.projectWhere, propertyLink: { propertyId: actor.propertyId } } };
    const data = currentUploadConsent(actor);
    await prisma.$transaction(async (tx) => {
      await tx.jobProgressPhotoUploadConsent.upsert({
        where: { jobId: id, job },
        create: { job: { connect: job }, jobVersion: data.jobVersion, contractorId: data.contractorId },
        update: { jobVersion: data.jobVersion, contractorId: data.contractorId },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ success: true }, { headers: projectHeaders });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code))
      return NextResponse.json({ error: "The project changed. Reload and review it." }, { status: 409, headers: projectHeaders });
    console.error("[JOB PROGRESS PHOTOS] Permission failed", error);
    return NextResponse.json({ error: "Unable to permit uploads." }, { status: 500, headers: projectHeaders });
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorizeJobProgressPhotos(id);
    if (actor.response) return actor.response;
    if (actor.role !== "homeowner")
      return NextResponse.json({ error: "Only the homeowner can revoke upload permission." }, { status: 403, headers: projectHeaders });
    await prisma.jobProgressPhotoUploadConsent.deleteMany({
      where: { jobId: id, job: { ...currentJobWhere(actor), savedProject: actor.projectWhere } },
    });
    return NextResponse.json({ success: true }, { headers: projectHeaders });
  } catch (error) {
    console.error("[JOB PROGRESS PHOTOS] Permission removal failed", error);
    return NextResponse.json({ error: "Unable to revoke upload permission." }, { status: 500, headers: projectHeaders });
  }
}
