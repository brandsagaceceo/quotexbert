import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { isPropertyDocumentReconciliationEnabled } from "@/lib/homeowner-property-document-reconciliation";
import { DocumentConflict, uploadPropertyDocument } from "@/lib/homeowner-property-document-upload";
import { activeProjectStatuses, currentJobWhere, projectHeaders } from "@/lib/job-project-participants";
import { authorizeJobProgressPhotos, currentUploadConsent, lockUploadConsent } from "@/lib/job-progress-photos";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string; documentId: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const { id, documentId } = await params;
    const actor = await authorizeJobProgressPhotos(id);
    if (actor.response) return actor.response;
    if (process.env.JOB_PROGRESS_PHOTO_CONTRACTOR_UPLOADS_ENABLED !== "true" || !isPropertyDocumentReconciliationEnabled())
      return NextResponse.json({ error: "Contractor photo uploads are not enabled." }, { status: 503, headers: projectHeaders });
    if (actor.role !== "contractor" || !activeProjectStatuses.includes(actor.job.status))
      return NextResponse.json({ error: "Only the assigned contractor can add photos to an active project." }, { status: 403, headers: projectHeaders });
    const consent = currentUploadConsent(actor);
    const where = {
      ...actor.documentWhere, id: documentId,
      project: { ...actor.documentWhere.project, postedAsLead: { ...currentJobWhere(actor), progressPhotoUploadConsent: consent } },
      progressShare: consent,
    };
    const document = await prisma.homeownerPropertyDocument.findFirst({
      where: { ...where, state: "pending" }, select: { state: true, contentType: true },
    });
    if (!document) return NextResponse.json({ error: "Pending photo not found." }, { status: 404, headers: projectHeaders });
    return await uploadPropertyDocument(request, { propertyId: actor.propertyId, documentId, document, where,
      guard: (tx) => lockUploadConsent(tx, consent) });
  } catch (error) {
    if (error instanceof DocumentConflict || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"))
      return NextResponse.json({ error: "The project or photo changed. Reload and review it." }, { status: 409, headers: projectHeaders });
    console.error("[JOB PROGRESS PHOTOS] Upload failed", error);
    return NextResponse.json({ error: "The upload could not be confirmed. Ask the homeowner to check the private project files before retrying." }, { status: 500, headers: projectHeaders });
  }
}
