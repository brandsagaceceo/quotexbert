import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { resolveHomeownerIdentity } from "@/lib/homeowner-auth";
import { areHomeownerPropertiesEnabled, parseProperty } from "@/lib/homeowner-properties";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

async function authorize() {
  if (!areHomeownerPropertiesEnabled())
    return { response: NextResponse.json({ error: "Property organization is not enabled." }, { status: 503, headers }) };
  const identity = await resolveHomeownerIdentity();
  if (!identity.success)
    return { response: NextResponse.json({ error: identity.error }, { status: identity.status, headers }) };
  return { homeownerIds: identity.homeownerIds, homeownerId: identity.user.dbUserId };
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200;
}

export async function GET() {
  try {
    const actor = await authorize();
    if (actor.response) return actor.response;
    const properties = await prisma.homeownerProperty.findMany({
      where: { homeownerId: { in: actor.homeownerIds } },
      select: {
        id: true, name: true, address: true, notes: true,
        projects: {
          where: { project: { homeownerId: { in: actor.homeownerIds } } },
          select: {
            projectId: true,
            project: {
              select: {
                title: true,
                postedAsLead: { select: { status: true, completedAt: true, homeownerConfirmedAt: true } },
              },
            },
          },
        },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return NextResponse.json({ properties }, { headers });
  } catch (error) {
    console.error("[HOMEOWNER PROPERTIES] Load failed", error);
    return NextResponse.json({ error: "Unable to load properties." }, { status: 500, headers });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await authorize();
    if (actor.response) return actor.response;
    const input = parseProperty(await readBoundedJson(request));
    if (!input) return NextResponse.json({ error: "Check the property details." }, { status: 400, headers });
    const property = await prisma.homeownerProperty.create({
      data: { ...input, homeownerId: actor.homeownerId },
      select: { id: true, name: true, address: true, notes: true },
    });
    return NextResponse.json({ property }, { status: 201, headers });
  } catch (error) {
    console.error("[HOMEOWNER PROPERTIES] Create failed", error);
    return NextResponse.json({ error: "Unable to save property." }, { status: 500, headers });
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await authorize();
    if (actor.response) return actor.response;
    const body = await readBoundedJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return NextResponse.json({ error: "Check the property details." }, { status: 400, headers });
    const input = body as Record<string, unknown>;
    if (input.action === "edit") {
      const property = parseProperty(input);
      if (!property || !isId(input.id)) return NextResponse.json({ error: "Check the property details." }, { status: 400, headers });
      const result = await prisma.homeownerProperty.updateMany({
        where: { id: input.id, homeownerId: { in: actor.homeownerIds } }, data: property,
      });
      if (result.count !== 1) return NextResponse.json({ error: "Property not found." }, { status: 404, headers });
      return NextResponse.json({ success: true }, { headers });
    }
    if (input.action !== "assign" || !isId(input.projectId) || (input.propertyId !== null && !isId(input.propertyId)))
      return NextResponse.json({ error: "Choose an owned project and property." }, { status: 400, headers });
    const projectId = input.projectId;
    const propertyId = input.propertyId;
    const result = await prisma.$transaction(async (tx) => {
      const projectWhere = { id: projectId, homeownerId: { in: actor.homeownerIds } };
      const project = await tx.savedProject.findFirst({ where: projectWhere, select: { id: true, propertyLink: { select: { propertyId: true } } } });
      if (!project) return "not_found";
      if (propertyId === null) {
        if (project.propertyLink && process.env.HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_DATABASE_READY === "true")
          await tx.homeownerPropertyRecordProject.deleteMany({ where: { project: projectWhere } });
        if (project.propertyLink && process.env.JOB_PROGRESS_PHOTOS_DATABASE_READY === "true") {
          await tx.jobProgressPhotoShare.deleteMany({ where: { document: { project: projectWhere } } });
          await tx.jobProgressPhotoUploadConsent.deleteMany({ where: { job: { savedProject: projectWhere } } });
        }
        await tx.savedProjectProperty.deleteMany({
          where: { project: projectWhere, property: { homeownerId: { in: actor.homeownerIds } } },
        });
        return "ok";
      }
      const propertyWhere = { id: propertyId, homeownerId: { in: actor.homeownerIds } };
      const property = await tx.homeownerProperty.findFirst({ where: propertyWhere, select: { id: true } });
      if (!property) return "not_found";
      if (project.propertyLink?.propertyId !== propertyId && process.env.HOMEOWNER_PROPERTY_RECORD_PROJECT_LINKS_DATABASE_READY === "true")
        await tx.homeownerPropertyRecordProject.deleteMany({ where: { project: projectWhere } });
      if (project.propertyLink?.propertyId !== propertyId && process.env.JOB_PROGRESS_PHOTOS_DATABASE_READY === "true") {
        await tx.jobProgressPhotoShare.deleteMany({ where: { document: { project: projectWhere } } });
        await tx.jobProgressPhotoUploadConsent.deleteMany({ where: { job: { savedProject: projectWhere } } });
      }
      const updated = await tx.savedProjectProperty.updateMany({
        where: { project: projectWhere, property: { homeownerId: { in: actor.homeownerIds } } },
        data: { propertyId },
      });
      if (!updated.count) await tx.savedProjectProperty.create({
        data: { project: { connect: projectWhere }, property: { connect: propertyWhere } },
      });
      return "ok";
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result === "not_found") return NextResponse.json({ error: "Project or property not found." }, { status: 404, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code))
      return NextResponse.json({ error: "The project or property changed. Refresh and try again." }, { status: 409, headers });
    console.error("[HOMEOWNER PROPERTIES] Update failed", error);
    return NextResponse.json({ error: "Unable to update property organization." }, { status: 500, headers });
  }
}

export async function DELETE(request: Request) {
  try {
    const actor = await authorize();
    if (actor.response) return actor.response;
    const body = await readBoundedJson(request);
    const id = body && typeof body === "object" && "id" in body ? body.id : null;
    if (!isId(id)) return NextResponse.json({ error: "Choose a property." }, { status: 400, headers });
    const result = await prisma.homeownerProperty.deleteMany({
      where: { id, homeownerId: { in: actor.homeownerIds } },
    });
    if (result.count !== 1) return NextResponse.json({ error: "Property not found." }, { status: 404, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2003", "P2014"].includes(error.code))
      return NextResponse.json({ error: "Remove this property's documents before deleting the property." }, { status: 409, headers });
    console.error("[HOMEOWNER PROPERTIES] Delete failed", error);
    return NextResponse.json({ error: "Unable to delete property." }, { status: 500, headers });
  }
}
