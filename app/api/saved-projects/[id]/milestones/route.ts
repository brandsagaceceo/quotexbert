import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { resolveHomeownerIdentity } from "@/lib/homeowner-auth";
import { prisma } from "@/lib/prisma";
import { areProjectMilestonesEnabled, parseMilestone } from "@/lib/saved-project-milestones";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store" };

async function authorize(id: string) {
  if (!areProjectMilestonesEnabled()) return { response: NextResponse.json({ error: "Project timelines are not enabled." }, { status: 503, headers }) };
  const identity = await resolveHomeownerIdentity();
  if (!identity.success) return { response: NextResponse.json({ error: identity.error }, { status: identity.status, headers }) };
  const where = { id, homeownerId: { in: identity.homeownerIds } };
  const project = await prisma.savedProject.findFirst({ where, select: { id: true } });
  if (!project) return { response: NextResponse.json({ error: "Project not found." }, { status: 404, headers }) };
  return { where };
}

async function readInput(request: Request) {
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > 10000)) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 10000) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const text = Buffer.concat(chunks).toString("utf8");
  try { return JSON.parse(text) as unknown; } catch { return null; }
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    const cursor = new URL(request.url).searchParams.get("cursor");
    if (cursor && (cursor.length > 200 || !await prisma.savedProjectMilestone.findFirst({
      where: { id: cursor, project: actor.where }, select: { id: true },
    }))) return NextResponse.json({ error: "Invalid timeline cursor." }, { status: 400, headers });
    const milestones = await prisma.savedProjectMilestone.findMany({
      where: { project: actor.where },
      orderBy: [{ plannedDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      take: 101, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const visible = milestones.slice(0, 100);
    return NextResponse.json({ milestones: visible, nextCursor: milestones.length > 100 ? visible[visible.length - 1]?.id : null }, { headers });
  } catch (error) {
    console.error("[PROJECT MILESTONES] Load failed", error);
    return NextResponse.json({ error: "Unable to load project timeline." }, { status: 500, headers });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    const input = parseMilestone(await readInput(request));
    if (!input) return NextResponse.json({ error: "Check the milestone details." }, { status: 400, headers });
    const milestone = await prisma.savedProjectMilestone.create({
      data: { ...input, project: { connect: actor.where } },
    });
    return NextResponse.json({ milestone }, { status: 201, headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025")
      return NextResponse.json({ error: "Project not found." }, { status: 404, headers });
    console.error("[PROJECT MILESTONES] Create failed", error);
    return NextResponse.json({ error: "Unable to save milestone." }, { status: 500, headers });
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    const body = await readInput(request);
    const input = parseMilestone(body);
    const milestoneId = body && typeof body === "object" && "id" in body ? body.id : null;
    if (!input || typeof milestoneId !== "string" || !milestoneId || milestoneId.length > 200)
      return NextResponse.json({ error: "Check the milestone details." }, { status: 400, headers });
    const result = await prisma.savedProjectMilestone.updateMany({
      where: { id: milestoneId, project: actor.where }, data: input,
    });
    if (result.count !== 1) return NextResponse.json({ error: "Milestone not found." }, { status: 404, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error("[PROJECT MILESTONES] Update failed", error);
    return NextResponse.json({ error: "Unable to update milestone." }, { status: 500, headers });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    const body = await readInput(request);
    const milestoneId = body && typeof body === "object" && "id" in body ? body.id : null;
    if (typeof milestoneId !== "string" || !milestoneId || milestoneId.length > 200)
      return NextResponse.json({ error: "Choose a milestone." }, { status: 400, headers });
    const result = await prisma.savedProjectMilestone.deleteMany({ where: { id: milestoneId, project: actor.where } });
    if (result.count !== 1) return NextResponse.json({ error: "Milestone not found." }, { status: 404, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error("[PROJECT MILESTONES] Delete failed", error);
    return NextResponse.json({ error: "Unable to delete milestone." }, { status: 500, headers });
  }
}
