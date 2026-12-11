import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { activeProjectStatuses, projectHeaders } from "@/lib/job-project-participants";
import { isPropertyDocumentReconciliationEnabled } from "@/lib/homeowner-property-document-reconciliation";
import { authorizeJobProgressPhotos, currentUploadConsent, selectedProgressPhotoId } from "@/lib/job-progress-photos";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorizeJobProgressPhotos(id);
    if (actor.response) return actor.response;
    const where = { jobId: id, contractorId: actor.contractorId, jobVersion: actor.job.updatedAt, document: actor.documentWhere };
    const cursor = new URL(request.url).searchParams.get("cursor");
    if (cursor && (cursor.length > 200 || !await prisma.jobProgressPhotoShare.findFirst({ where: { ...where, documentId: cursor }, select: { documentId: true } })))
      return NextResponse.json({ error: "Invalid photo cursor." }, { status: 400, headers: projectHeaders });
    const shares = await prisma.jobProgressPhotoShare.findMany({
      where, select: { document: { select: { id: true, title: true, kind: true, occurredOn: true, createdAt: true } } },
      orderBy: [{ document: { occurredOn: { sort: "desc", nulls: "last" } } }, { documentId: "asc" }],
      take: 101, ...(cursor ? { cursor: { documentId: cursor }, skip: 1 } : {}),
    });
    const uploadAvailable = process.env.JOB_PROGRESS_PHOTO_CONTRACTOR_UPLOADS_ENABLED === "true" && isPropertyDocumentReconciliationEnabled();
    const uploadAllowed = Boolean(await prisma.jobProgressPhotoUploadConsent.findFirst({
      where: { ...currentUploadConsent(actor), job: { savedProject: { ...actor.projectWhere, propertyLink: { propertyId: actor.propertyId } } } },
      select: { jobId: true },
    }));
    const canUpload = actor.role === "contractor" && activeProjectStatuses.includes(actor.job.status) && uploadAvailable && uploadAllowed;
    return NextResponse.json({ role: actor.role, canUpload, uploadAllowed, uploadAvailable, canManageUploads: actor.role === "homeowner" && (uploadAllowed || (uploadAvailable && activeProjectStatuses.includes(actor.job.status))), photos: shares.slice(0, 100).map((share) => share.document),
      nextCursor: shares.length > 100 ? shares[99]?.document.id : null }, { headers: projectHeaders });
  } catch (error) {
    console.error("[JOB PROGRESS PHOTOS] Load failed", error);
    return NextResponse.json({ error: "Unable to load shared photos." }, { status: 500, headers: projectHeaders });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorizeJobProgressPhotos(id);
    if (actor.response) return actor.response;
    if (actor.role !== "homeowner")
      return NextResponse.json({ error: "Only the homeowner can share existing photos." }, { status: 403, headers: projectHeaders });
    const documentId = selectedProgressPhotoId(await readBoundedJson(request));
    if (!documentId) return NextResponse.json({ error: "Choose a photo." }, { status: 400, headers: projectHeaders });
    const documentWhere = { ...actor.documentWhere, id: documentId };
    const data = { jobId: id, jobVersion: actor.job.updatedAt, contractorId: actor.contractorId };
    const shared = await prisma.$transaction(async (tx) => {
      const document = await tx.homeownerPropertyDocument.findFirst({ where: documentWhere, select: { id: true } });
      if (!document) return false;
      await tx.jobProgressPhotoShare.upsert({
        where: { documentId, document: documentWhere },
        create: { ...data, document: { connect: documentWhere } }, update: data,
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!shared) return NextResponse.json({ error: "Photo not found." }, { status: 404, headers: projectHeaders });
    return NextResponse.json({ success: true }, { headers: projectHeaders });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code))
      return NextResponse.json({ error: "The project changed. Reload and review it." }, { status: 409, headers: projectHeaders });
    console.error("[JOB PROGRESS PHOTOS] Share failed", error);
    return NextResponse.json({ error: "Unable to share the photo." }, { status: 500, headers: projectHeaders });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorizeJobProgressPhotos(id);
    if (actor.response) return actor.response;
    if (actor.role !== "homeowner") return NextResponse.json({ error: "Only the homeowner can stop sharing." }, { status: 403, headers: projectHeaders });
    const documentId = selectedProgressPhotoId(await readBoundedJson(request));
    if (!documentId) return NextResponse.json({ error: "Choose a photo." }, { status: 400, headers: projectHeaders });
    const result = await prisma.jobProgressPhotoShare.deleteMany({
      where: { documentId, jobId: id, document: actor.documentWhere },
    });
    if (result.count !== 1) return NextResponse.json({ error: "Shared photo not found." }, { status: 404, headers: projectHeaders });
    return NextResponse.json({ success: true }, { headers: projectHeaders });
  } catch (error) {
    console.error("[JOB PROGRESS PHOTOS] Unshare failed", error);
    return NextResponse.json({ error: "Unable to stop sharing the photo." }, { status: 500, headers: projectHeaders });
  }
}
