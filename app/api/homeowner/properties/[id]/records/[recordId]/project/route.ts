import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { resolveHomeownerIdentity } from "@/lib/homeowner-auth";
import { arePropertyRecordProjectLinksEnabled } from "@/lib/homeowner-property-records";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string; recordId: string }> };
const headers = { "Cache-Control": "private, no-store" };

export async function PUT(request: Request, { params }: Context) {
  try {
    if (!arePropertyRecordProjectLinksEnabled())
      return NextResponse.json({ error: "Project history links are not enabled." }, { status: 503, headers });
    const identity = await resolveHomeownerIdentity();
    if (!identity.success) return NextResponse.json({ error: identity.error }, { status: identity.status, headers });
    const { id, recordId } = await params;
    const body = await readBoundedJson(request);
    const projectId = body && typeof body === "object" && "projectId" in body ? body.projectId : undefined;
    if (projectId !== null && (typeof projectId !== "string" || !projectId || projectId.length > 200))
      return NextResponse.json({ error: "Choose a project." }, { status: 400, headers });
    const property = { id, homeownerId: { in: identity.homeownerIds } };
    const record = { id: recordId, property };
    const result = await prisma.$transaction(async (tx) => {
      if (!await tx.homeownerPropertyRecord.findFirst({ where: record, select: { id: true } })) return false;
      if (projectId === null) {
        await tx.homeownerPropertyRecordProject.deleteMany({ where: { recordId, record } });
      } else {
        const project = { id: projectId, homeownerId: { in: identity.homeownerIds }, propertyLink: { property } };
        if (!await tx.savedProject.findFirst({ where: project, select: { id: true } })) return false;
        await tx.homeownerPropertyRecordProject.upsert({
          where: { recordId, record },
          create: { record: { connect: record }, project: { connect: project } },
          update: { project: { connect: project } },
        });
      }
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!result) return NextResponse.json({ error: "Record or project not found for this property." }, { status: 404, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code))
      return NextResponse.json({ error: "The project or property changed. Reload and try again." }, { status: 409, headers });
    console.error("[PROPERTY HISTORY] Project link failed", error);
    return NextResponse.json({ error: "Unable to update the project link." }, { status: 500, headers });
  }
}
