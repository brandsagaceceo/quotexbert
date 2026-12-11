import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { parsePropertyDocument } from "@/lib/homeowner-property-documents";
import { isPropertyDocumentReconciliationEnabled } from "@/lib/homeowner-property-document-reconciliation";
import { DocumentConflict } from "@/lib/homeowner-property-document-upload";
import { activeProjectStatuses, currentJobWhere, projectHeaders } from "@/lib/job-project-participants";
import { authorizeJobProgressPhotos, currentUploadConsent, lockUploadConsent } from "@/lib/job-progress-photos";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorizeJobProgressPhotos(id);
    if (actor.response) return actor.response;
    if (process.env.JOB_PROGRESS_PHOTO_CONTRACTOR_UPLOADS_ENABLED !== "true" || !isPropertyDocumentReconciliationEnabled())
      return NextResponse.json({ error: "Contractor photo uploads are not enabled." }, { status: 503, headers: projectHeaders });
    if (actor.role !== "contractor" || !activeProjectStatuses.includes(actor.job.status))
      return NextResponse.json({ error: "Only the assigned contractor can add photos to an active project." }, { status: 403, headers: projectHeaders });
    const input = parsePropertyDocument(await readBoundedJson(request));
    if (!input || input.projectId || !["before_photo", "progress_photo", "after_photo"].includes(input.kind) ||
        input.contentType === "application/pdf")
      return NextResponse.json({ error: "Check the photo details and file type." }, { status: 400, headers: projectHeaders });
    const { projectId: _projectId, ...details } = input;
    const consent = currentUploadConsent(actor);
    const document = await prisma.$transaction(async (tx) => {
      await lockUploadConsent(tx, consent);
      return tx.homeownerPropertyDocument.create({
        data: {
          id: randomUUID(), ...details,
          property: { connect: { id: actor.propertyId, homeownerId: actor.job.homeownerId, homeowner: { isActive: true } } },
          project: { connect: { ...actor.projectWhere, propertyLink: { propertyId: actor.propertyId },
            postedAsLead: { ...currentJobWhere(actor), progressPhotoUploadConsent: consent } } },
          progressShare: { create: consent },
        }, select: { id: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ document }, { status: 201, headers: projectHeaders });
  } catch (error) {
    if (error instanceof DocumentConflict || (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code)))
      return NextResponse.json({ error: "The project changed. Reload and review it." }, { status: 409, headers: projectHeaders });
    console.error("[JOB PROGRESS PHOTOS] Preparation failed", error);
    return NextResponse.json({ error: "Unable to prepare the photo." }, { status: 500, headers: projectHeaders });
  }
}
