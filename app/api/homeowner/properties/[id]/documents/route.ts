import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { authorizePropertyDocuments, documentHeaders, parsePropertyDocument } from "@/lib/homeowner-property-documents";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorizePropertyDocuments(id);
    if (actor.response) return actor.response;
    const search = new URL(request.url).searchParams;
    const cursor = search.get("cursor");
    const projectId = search.get("projectId");
    if (projectId !== null && (!projectId || projectId.length > 200))
      return NextResponse.json({ error: "Invalid project." }, { status: 400, headers: documentHeaders });
    const where = {
      property: actor.where,
      ...(projectId ? { projectId, project: { homeownerId: { in: actor.homeownerIds }, propertyLink: { property: actor.where } } } : {}),
    };
    if (cursor && (cursor.length > 200 || !await prisma.homeownerPropertyDocument.findFirst({
      where: { id: cursor, ...where }, select: { id: true },
    }))) return NextResponse.json({ error: "Invalid document cursor." }, { status: 400, headers: documentHeaders });
    const documents = await prisma.homeownerPropertyDocument.findMany({
      where,
      select: { id: true, title: true, kind: true, occurredOn: true, state: true, createdAt: true, projectId: true },
      orderBy: [{ occurredOn: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }, { id: "desc" }], take: 101,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const visible = documents.slice(0, 100);
    return NextResponse.json({ documents: visible, nextCursor: documents.length > 100 ? visible[visible.length - 1]?.id : null }, { headers: documentHeaders });
  } catch (error) {
    console.error("[PROPERTY DOCUMENTS] Load failed", error);
    return NextResponse.json({ error: "Unable to load documents." }, { status: 500, headers: documentHeaders });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorizePropertyDocuments(id);
    if (actor.response) return actor.response;
    const input = parsePropertyDocument(await readBoundedJson(request));
    if (!input) return NextResponse.json({ error: "Check the document details and file type." }, { status: 400, headers: documentHeaders });
    const { projectId, ...details } = input;
    const document = await prisma.homeownerPropertyDocument.create({
      data: {
        id: randomUUID(), ...details, property: { connect: actor.where },
        ...(projectId ? { project: { connect: { id: projectId, homeownerId: { in: actor.homeownerIds }, propertyLink: { property: actor.where } } } } : {}),
      },
      select: { id: true },
    });
    return NextResponse.json({ document }, { status: 201, headers: documentHeaders });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025")
      return NextResponse.json({ error: "Property not found." }, { status: 404, headers: documentHeaders });
    console.error("[PROPERTY DOCUMENTS] Create failed", error);
    return NextResponse.json({ error: "Unable to prepare the document." }, { status: 500, headers: documentHeaders });
  }
}
