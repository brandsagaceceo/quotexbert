import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { resolveHomeownerIdentity } from "@/lib/homeowner-auth";
import { arePropertyRecordCostBasesEnabled, arePropertyRecordProjectLinksEnabled, arePropertyRecordsEnabled, parsePropertyRecord, parsePropertyRecordCostBasis } from "@/lib/homeowner-property-records";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store" };

async function authorize(id: string) {
  if (!arePropertyRecordsEnabled()) return { response: NextResponse.json({ error: "Property history is not enabled." }, { status: 503, headers }) };
  const identity = await resolveHomeownerIdentity();
  if (!identity.success) return { response: NextResponse.json({ error: identity.error }, { status: identity.status, headers }) };
  const where = { id, homeownerId: { in: identity.homeownerIds } };
  const property = await prisma.homeownerProperty.findFirst({ where, select: { id: true } });
  if (!property) return { response: NextResponse.json({ error: "Property not found." }, { status: 404, headers }) };
  return { where, homeownerIds: identity.homeownerIds };
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    const search = new URL(request.url).searchParams;
    const cursor = search.get("cursor");
    const projectId = search.get("projectId");
    const projectLinksEnabled = arePropertyRecordProjectLinksEnabled();
    if (projectId !== null && (!projectId || projectId.length > 200))
      return NextResponse.json({ error: "Invalid project." }, { status: 400, headers });
    if (projectId && !projectLinksEnabled)
      return NextResponse.json({ error: "Project history links are not enabled." }, { status: 503, headers });
    const where = {
      property: actor.where,
      ...(projectId ? { projectLink: { project: { id: projectId, homeownerId: { in: actor.homeownerIds }, propertyLink: { property: actor.where } } } } : {}),
    };
    if (cursor && (cursor.length > 200 || !await prisma.homeownerPropertyRecord.findFirst({
      where: { id: cursor, ...where }, select: { id: true },
    }))) return NextResponse.json({ error: "Invalid history cursor." }, { status: 400, headers });
    const records = await prisma.homeownerPropertyRecord.findMany({
      where,
      orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      take: 101, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const visible = records.slice(0, 100);
    const costBasisEnabled = arePropertyRecordCostBasesEnabled();
    const bases = costBasisEnabled ? await prisma.homeownerPropertyRecordCostBasis.findMany({
      where: { recordId: { in: visible.map((record) => record.id) }, record: { property: actor.where } },
      select: { recordId: true, recordUpdatedAt: true, basis: true },
    }) : [];
    const links = projectLinksEnabled ? await prisma.homeownerPropertyRecordProject.findMany({
      where: { recordId: { in: visible.map((record) => record.id) }, record: { property: actor.where },
        project: { homeownerId: { in: actor.homeownerIds }, propertyLink: { property: actor.where } } },
      select: { recordId: true, projectId: true },
    }) : [];
    const result = visible.map((record) => {
      const basis = bases.find((entry) => entry.recordId === record.id && entry.recordUpdatedAt.getTime() === record.updatedAt.getTime());
      return { ...record, projectId: links.find((link) => link.recordId === record.id)?.projectId ?? null,
        costBasis: record.costCents !== null && (basis?.basis === "actual" || basis?.basis === "estimated") ? basis.basis : "unspecified" };
    });
    return NextResponse.json({ records: result, costBasisEnabled, projectLinksEnabled, nextCursor: records.length > 100 ? visible[visible.length - 1]?.id : null }, { headers });
  } catch (error) {
    console.error("[PROPERTY HISTORY] Load failed", error);
    return NextResponse.json({ error: "Unable to load property history." }, { status: 500, headers });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    const body = await readBoundedJson(request);
    const input = parsePropertyRecord(body);
    const basis = parsePropertyRecordCostBasis(body);
    if (!input || !basis || (input.costCents === null && basis !== "unspecified"))
      return NextResponse.json({ error: "Check the history record and amount classification." }, { status: 400, headers });
    if (basis !== "unspecified" && !arePropertyRecordCostBasesEnabled())
      return NextResponse.json({ error: "Amount classification is not enabled." }, { status: 503, headers });
    const record = basis === "unspecified" ? await prisma.homeownerPropertyRecord.create({ data: { ...input, property: { connect: actor.where } } }) :
      await prisma.$transaction(async (tx) => {
        const created = await tx.homeownerPropertyRecord.create({ data: { ...input, property: { connect: actor.where } } });
        await tx.homeownerPropertyRecordCostBasis.create({ data: { recordId: created.id, basis, recordUpdatedAt: created.updatedAt } });
        return created;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ record }, { status: 201, headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code))
      return NextResponse.json({ error: "The property or record changed. Reload and try again." }, { status: 409, headers });
    console.error("[PROPERTY HISTORY] Create failed", error);
    return NextResponse.json({ error: "Unable to save history record." }, { status: 500, headers });
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    const body = await readBoundedJson(request);
    const input = parsePropertyRecord(body);
    const basis = parsePropertyRecordCostBasis(body);
    const recordId = body && typeof body === "object" && "id" in body ? body.id : null;
    if (!input || !basis || (input.costCents === null && basis !== "unspecified") || typeof recordId !== "string" || !recordId || recordId.length > 200)
      return NextResponse.json({ error: "Check the history record." }, { status: 400, headers });
    if (basis !== "unspecified" && !arePropertyRecordCostBasesEnabled())
      return NextResponse.json({ error: "Amount classification is not enabled." }, { status: 503, headers });
    const where = { id: recordId, property: actor.where };
    const basisProvided = !!body && typeof body === "object" && "costBasis" in body;
    const result = process.env.HOMEOWNER_PROPERTY_RECORD_COST_BASIS_DATABASE_READY !== "true" ?
      await prisma.homeownerPropertyRecord.updateMany({ where, data: input }) :
      await prisma.$transaction(async (tx) => {
        const previous = await tx.homeownerPropertyRecord.findFirst({ where, select: { costCents: true, updatedAt: true } });
        if (!previous) return { count: 0 };
        const updated = await tx.homeownerPropertyRecord.updateMany({ where, data: input });
        if (updated.count !== 1) return updated;
        if (basis === "unspecified" && (basisProvided || previous.costCents !== input.costCents)) {
          await tx.homeownerPropertyRecordCostBasis.deleteMany({ where: { recordId, record: { property: actor.where } } });
        } else {
          const record = await tx.homeownerPropertyRecord.findFirstOrThrow({ where, select: { updatedAt: true } });
          if (basis === "unspecified") {
            await tx.homeownerPropertyRecordCostBasis.updateMany({
              where: { recordId, recordUpdatedAt: previous.updatedAt, record: { property: actor.where } },
              data: { recordUpdatedAt: record.updatedAt },
            });
          } else {
            await tx.homeownerPropertyRecordCostBasis.upsert({
              where: { recordId, record: { property: actor.where } },
              create: { record: { connect: where }, basis, recordUpdatedAt: record.updatedAt },
              update: { basis, recordUpdatedAt: record.updatedAt },
            });
          }
        }
        return updated;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.count !== 1) return NextResponse.json({ error: "Record not found." }, { status: 404, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code))
      return NextResponse.json({ error: "The record changed. Reload and try again." }, { status: 409, headers });
    console.error("[PROPERTY HISTORY] Update failed", error);
    return NextResponse.json({ error: "Unable to update history record." }, { status: 500, headers });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    const body = await readBoundedJson(request);
    const recordId = body && typeof body === "object" && "id" in body ? body.id : null;
    if (typeof recordId !== "string" || !recordId || recordId.length > 200)
      return NextResponse.json({ error: "Choose a history record." }, { status: 400, headers });
    const result = await prisma.homeownerPropertyRecord.deleteMany({ where: { id: recordId, property: actor.where } });
    if (result.count !== 1) return NextResponse.json({ error: "Record not found." }, { status: 404, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error("[PROPERTY HISTORY] Delete failed", error);
    return NextResponse.json({ error: "Unable to delete history record." }, { status: 500, headers });
  }
}
