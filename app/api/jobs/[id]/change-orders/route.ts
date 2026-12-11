import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { areJobChangeOrdersEnabled, parseJobChangeOrder } from "@/lib/job-change-orders";
import { activeProjectStatuses, currentJobWhere, getJobProjectParticipant, projectHeaders } from "@/lib/job-project-participants";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
const headers = projectHeaders;

async function authorize(jobId: string) {
  if (!areJobChangeOrdersEnabled()) return { response: NextResponse.json({ error: "Change orders are not enabled." }, { status: 503, headers }) };
  return getJobProjectParticipant(jobId);
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    const where = {
      jobId: id, homeownerId: actor.job.homeownerId, job: currentJobWhere(actor),
      ...(actor.role === "contractor" ? { contractorId: actor.contractorId, jobVersion: actor.job.updatedAt } : {}),
    };
    const cursor = new URL(request.url).searchParams.get("cursor");
    if (cursor && (cursor.length > 200 || !await prisma.jobChangeOrder.findFirst({ where: { ...where, id: cursor }, select: { id: true } })))
      return NextResponse.json({ error: "Invalid change-order cursor." }, { status: 400, headers });
    const orders = await prisma.jobChangeOrder.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 101,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true, title: true, scope: true, scheduleImpact: true, amountDeltaCents: true, status: true,
        requestedByRole: true, requestedById: true, contractorId: true, jobVersion: true, createdAt: true, respondedAt: true,
      },
    });
    const active = activeProjectStatuses.includes(actor.job.status);
    const visible = orders.slice(0, 100).map((order) => {
      const current = order.contractorId === actor.contractorId && order.jobVersion?.getTime() === actor.job.updatedAt.getTime();
      return {
        id: order.id, title: order.title, scope: order.scope, scheduleImpact: order.scheduleImpact,
        amountDeltaCents: order.amountDeltaCents, status: order.status, requestedByRole: order.requestedByRole,
        createdAt: order.createdAt, respondedAt: order.respondedAt, current,
        canRespond: active && current && order.status === "pending" && order.requestedById !== actor.userId,
        canWithdraw: active && order.status === "pending" && order.requestedById === actor.userId &&
          (actor.role === "homeowner" || current),
      };
    });
    return NextResponse.json({ orders: visible, canCreate: active, nextCursor: orders.length > 100 ? visible[99]?.id : null }, { headers });
  } catch (error) {
    console.error("[CHANGE ORDERS] Load failed", error);
    return NextResponse.json({ error: "Unable to load change orders." }, { status: 500, headers });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    if (!activeProjectStatuses.includes(actor.job.status)) return NextResponse.json({ error: "This job is read only." }, { status: 409, headers });
    const input = parseJobChangeOrder(await readBoundedJson(request));
    if (!input) return NextResponse.json({ error: "Check the change-order details." }, { status: 400, headers });
    const order = await prisma.jobChangeOrder.create({
      data: { title: input.title, scope: input.scope, scheduleImpact: input.scheduleImpact, amountDeltaCents: input.amountDeltaCents,
        homeownerId: actor.job.homeownerId, contractorId: actor.contractorId,
        jobVersion: actor.job.updatedAt, requestedById: actor.userId, requestedByRole: actor.role,
        job: { connect: { ...currentJobWhere(actor), status: { in: activeProjectStatuses } } } },
      select: { id: true },
    });
    return NextResponse.json({ id: order.id }, { status: 201, headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025")
      return NextResponse.json({ error: "The job changed. Reload and review it." }, { status: 409, headers });
    console.error("[CHANGE ORDERS] Create failed", error);
    return NextResponse.json({ error: "Unable to save change order." }, { status: 500, headers });
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if (actor.response) return actor.response;
    if (!activeProjectStatuses.includes(actor.job.status)) return NextResponse.json({ error: "This job is read only." }, { status: 409, headers });
    const body = await readBoundedJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return NextResponse.json({ error: "Choose an action." }, { status: 400, headers });
    const input = body as Record<string, unknown>;
    if (typeof input.id !== "string" || !input.id || input.id.length > 200 ||
        (input.action !== "approve" && input.action !== "reject" && input.action !== "withdraw"))
      return NextResponse.json({ error: "Choose an action." }, { status: 400, headers });
    const withdraw = input.action === "withdraw";
    const result = await prisma.jobChangeOrder.updateMany({
      where: {
        id: input.id, jobId: id, homeownerId: actor.job.homeownerId, status: "pending",
        job: { ...currentJobWhere(actor), status: { in: activeProjectStatuses } },
        requestedById: withdraw ? actor.userId : { not: actor.userId },
        ...(!withdraw || actor.role === "contractor" ? { contractorId: actor.contractorId, jobVersion: actor.job.updatedAt } : {}),
      },
      data: { status: withdraw ? "withdrawn" : input.action === "approve" ? "approved" : "rejected",
        respondedById: actor.userId, respondedAt: new Date() },
    });
    if (result.count !== 1) return NextResponse.json({ error: "The request or assignment changed, or this action is not permitted. Reload and review it." }, { status: 409, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error("[CHANGE ORDERS] Response failed", error);
    return NextResponse.json({ error: "Unable to update change order." }, { status: 500, headers });
  }
}
