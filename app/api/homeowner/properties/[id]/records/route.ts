import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { resolveHomeownerIdentity } from "@/lib/homeowner-auth";
import { arePropertyRecordsEnabled, parsePropertyRecord } from "@/lib/homeowner-property-records";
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
  return { where };
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    const cursor = new URL(request.url).searchParams.get("cursor");
    if (cursor && (cursor.length > 200 || !await prisma.homeownerPropertyRecord.findFirst({
      where: { id: cursor, property: actor.where }, select: { id: true },
    }))) return NextResponse.json({ error: "Invalid history cursor." }, { status: 400, headers });
    const records = await prisma.homeownerPropertyRecord.findMany({
      where: { property: actor.where },
      orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      take: 101, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const visible = records.slice(0, 100);
    return NextResponse.json({ records: visible, nextCursor: records.length > 100 ? visible[visible.length - 1]?.id : null }, { headers });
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
    const input = parsePropertyRecord(await readBoundedJson(request));
    if (!input) return NextResponse.json({ error: "Check the history record." }, { status: 400, headers });
    const record = await prisma.homeownerPropertyRecord.create({ data: { ...input, property: { connect: actor.where } } });
    return NextResponse.json({ record }, { status: 201, headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025")
      return NextResponse.json({ error: "Property not found." }, { status: 404, headers });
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
    const recordId = body && typeof body === "object" && "id" in body ? body.id : null;
    if (!input || typeof recordId !== "string" || !recordId || recordId.length > 200)
      return NextResponse.json({ error: "Check the history record." }, { status: 400, headers });
    const result = await prisma.homeownerPropertyRecord.updateMany({ where: { id: recordId, property: actor.where }, data: input });
    if (result.count !== 1) return NextResponse.json({ error: "Record not found." }, { status: 404, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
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
