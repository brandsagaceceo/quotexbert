import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { readBoundedJson } from "@/lib/bounded-json-body";
import {
  arePrivateProjectChangeOrdersEnabled,
  getPrivateProjectChangeOrderLinkEpoch,
  parseJobChangeOrder,
} from "@/lib/job-change-orders";
import { getCrmContractor } from "@/lib/contractor-crm/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

async function authorize(projectId: string) {
  if (!arePrivateProjectChangeOrdersEnabled()) {
    return { response: NextResponse.json({ error: "Private project change orders are not enabled." }, { status: 503, headers }) };
  }
  const actor = await getCrmContractor();
  if ("response" in actor && actor.response) return actor;
  const project = await prisma.savedProject.findFirst({
    where: { id: projectId, homeownerId: null, privateCustomer: { contractorId: actor.contractorId } },
    select: {
      id: true, status: true, updatedAt: true,
      privateCustomer: { select: { id: true, updatedAt: true, contractorId: true } },
    },
  });
  const privateCustomer = project?.privateCustomer;
  if (!project || !privateCustomer || privateCustomer.contractorId !== actor.contractorId)
    return { response: NextResponse.json({ error: "Private project not found." }, { status: 404, headers }) };
  return { contractorId: actor.contractorId, project: { ...project, privateCustomer } };
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if ("response" in actor) return actor.response;
    const where = { privateProjectId: id, contractorId: actor.contractorId };
    const cursor = new URL(request.url).searchParams.get("cursor");
    if (cursor && (cursor.length > 200 || !await prisma.jobChangeOrder.findFirst({ where: { ...where, id: cursor }, select: { id: true } })))
      return NextResponse.json({ error: "Invalid change-order cursor." }, { status: 400, headers });
    const orders = await prisma.jobChangeOrder.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 101,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true, title: true, scope: true, scheduleImpact: true, amountDeltaCents: true,
        materialsDeltaCents: true, labourDeltaCents: true, timelineDeltaDays: true,
        status: true, requestedByRole: true, createdAt: true, respondedAt: true,
        projectVersion: true, customerVersion: true, customerId: true,
        customerReviewTokenHash: true, customerReviewExpiresAt: true, customerReviewEpoch: true,
      },
    });
    const epoch = getPrivateProjectChangeOrderLinkEpoch();
    const canCreate = actor.project.status === "draft";
    const visible = orders.slice(0, 100).map((order) => {
      const current = canCreate && order.customerId === actor.project.privateCustomer.id &&
        order.projectVersion?.getTime() === actor.project.updatedAt.getTime() &&
        order.customerVersion?.getTime() === actor.project.privateCustomer.updatedAt.getTime();
      const customerReviewLinkActive = current && order.status === "pending" &&
        order.customerReviewTokenHash !== null && order.customerReviewExpiresAt !== null &&
        order.customerReviewExpiresAt > new Date() && order.customerReviewEpoch === epoch;
      return {
        id: order.id, title: order.title, scope: order.scope, scheduleImpact: order.scheduleImpact,
        amountDeltaCents: order.amountDeltaCents, materialsDeltaCents: order.materialsDeltaCents,
        labourDeltaCents: order.labourDeltaCents, timelineDeltaDays: order.timelineDeltaDays,
        status: order.status, requestedByRole: order.requestedByRole, createdAt: order.createdAt,
        respondedAt: order.respondedAt, current, customerReviewLinkActive,
        customerReviewExpiresAt: customerReviewLinkActive ? order.customerReviewExpiresAt : null,
        canCreateCustomerReviewLink: current && order.status === "pending" && !customerReviewLinkActive,
        canRevokeCustomerReviewLink: customerReviewLinkActive,
        canWithdraw: canCreate && order.status === "pending",
      };
    });
    return NextResponse.json({ orders: visible, canCreate, nextCursor: orders.length > 100 ? visible[99]?.id : null }, { headers });
  } catch (error) {
    console.error("[PRIVATE PROJECT CHANGE ORDERS] Load failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load private project change orders." }, { status: 500, headers });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if ("response" in actor) return actor.response;
    if (actor.project.status !== "draft")
      return NextResponse.json({ error: "Archived private projects are read only." }, { status: 409, headers });
    const input = parseJobChangeOrder(await readBoundedJson(request));
    if (!input) return NextResponse.json({ error: "Check the change-order details." }, { status: 400, headers });
    const order = await prisma.jobChangeOrder.create({
      data: {
        title: input.title, scope: input.scope, scheduleImpact: input.scheduleImpact,
        amountDeltaCents: input.amountDeltaCents, materialsDeltaCents: input.materialsDeltaCents,
        labourDeltaCents: input.labourDeltaCents, timelineDeltaDays: input.timelineDeltaDays,
        homeownerId: null, jobId: null, jobVersion: null, contractorId: actor.contractorId,
        projectVersion: actor.project.updatedAt, customerVersion: actor.project.privateCustomer.updatedAt,
        requestedById: actor.contractorId, requestedByRole: "contractor",
        privateProjectId: actor.project.id, customerId: actor.project.privateCustomer.id,
      },
      select: { id: true },
    });
    return NextResponse.json({ id: order.id }, { status: 201, headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2025", "P2034"].includes(error.code))
      return NextResponse.json({ error: "The project or customer changed. Reload and review it." }, { status: 409, headers });
    console.error("[PRIVATE PROJECT CHANGE ORDERS] Create failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to save the private project change order." }, { status: 500, headers });
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if ("response" in actor) return actor.response;
    if (actor.project.status !== "draft")
      return NextResponse.json({ error: "Archived private projects are read only." }, { status: 409, headers });
    const body = await readBoundedJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return NextResponse.json({ error: "Choose an action." }, { status: 400, headers });
    const input = body as Record<string, unknown>;
    if (typeof input.id !== "string" || !input.id || input.id.length > 200 || input.action !== "withdraw")
      return NextResponse.json({ error: "Only a pending request can be withdrawn by the contractor." }, { status: 400, headers });
    const result = await prisma.jobChangeOrder.updateMany({
      where: { id: input.id, privateProjectId: id, contractorId: actor.contractorId, status: "pending" },
      data: {
        status: "withdrawn", respondedById: actor.contractorId, respondedAt: new Date(),
        customerReviewTokenHash: null, customerReviewExpiresAt: null, customerReviewEpoch: null,
      },
    });
    if (result.count !== 1)
      return NextResponse.json({ error: "The request changed or is no longer available. Reload and review it." }, { status: 409, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error("[PRIVATE PROJECT CHANGE ORDERS] Withdraw failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to withdraw the private project change order." }, { status: 500, headers });
  }
}
