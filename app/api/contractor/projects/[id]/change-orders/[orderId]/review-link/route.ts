import { NextResponse } from "next/server";
import { arePrivateProjectChangeOrdersEnabled, getPrivateProjectChangeOrderLinkEpoch } from "@/lib/job-change-orders";
import { createPrivateCustomerToken } from "@/lib/contractor-crm/private-customer-token";
import { getCrmContractor } from "@/lib/contractor-crm/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string; orderId: string }> };
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

async function authorize(projectId: string) {
  if (!arePrivateProjectChangeOrdersEnabled())
    return { response: NextResponse.json({ error: "Private project change orders are not enabled." }, { status: 503, headers }) };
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

export async function POST(_request: Request, { params }: Context) {
  try {
    const { id, orderId } = await params;
    const actor = await authorize(id);
    if ("response" in actor) return actor.response;
    if (actor.project.status !== "draft")
      return NextResponse.json({ error: "Archived private projects are read only." }, { status: 409, headers });
    const linkEpoch = getPrivateProjectChangeOrderLinkEpoch();
    if (!linkEpoch) return NextResponse.json({ error: "Customer review links are unavailable." }, { status: 503, headers });
    const order = await prisma.jobChangeOrder.findFirst({
      where: { id: orderId, privateProjectId: id, contractorId: actor.contractorId, customerId: actor.project.privateCustomer.id },
      select: {
        id: true, status: true, projectVersion: true, customerVersion: true,
        customerReviewTokenHash: true, customerReviewExpiresAt: true, customerReviewEpoch: true, updatedAt: true,
      },
    });
    if (!order) return NextResponse.json({ error: "Change order not found." }, { status: 404, headers });
    if (order.status !== "pending" || order.projectVersion?.getTime() !== actor.project.updatedAt.getTime() ||
        order.customerVersion?.getTime() !== actor.project.privateCustomer.updatedAt.getTime())
      return NextResponse.json({ error: "This change order is no longer current and cannot be shared." }, { status: 409, headers });
    if (order.customerReviewTokenHash && order.customerReviewExpiresAt &&
        order.customerReviewExpiresAt > new Date() && order.customerReviewEpoch === linkEpoch)
      return NextResponse.json({ error: "An active review link already exists. Revoke it before creating another." }, { status: 409, headers });

    const token = createPrivateCustomerToken();
    const result = await prisma.jobChangeOrder.updateMany({
      where: {
        id: order.id, privateProjectId: id, contractorId: actor.contractorId,
        customerId: actor.project.privateCustomer.id, status: "pending",
        projectVersion: actor.project.updatedAt, customerVersion: actor.project.privateCustomer.updatedAt,
        updatedAt: order.updatedAt, customerReviewTokenHash: order.customerReviewTokenHash,
        privateProject: {
          id, homeownerId: null, status: "draft", updatedAt: actor.project.updatedAt,
          privateCustomer: {
            id: actor.project.privateCustomer.id, contractorId: actor.contractorId,
            updatedAt: actor.project.privateCustomer.updatedAt,
          },
        },
      },
      data: {
        customerReviewTokenHash: token.tokenHash, customerReviewExpiresAt: token.expiresAt,
        customerReviewEpoch: linkEpoch,
      },
    });
    if (result.count !== 1)
      return NextResponse.json({ error: "The project or change order changed. Reload and review it." }, { status: 409, headers });
    return NextResponse.json({ token: token.token, expiresAt: token.expiresAt }, { headers });
  } catch (error) {
    console.error("[PRIVATE PROJECT CHANGE ORDER LINK] Issue failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to create the customer review link." }, { status: 500, headers });
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  try {
    const { id, orderId } = await params;
    const actor = await authorize(id);
    if ("response" in actor) return actor.response;
    const result = await prisma.jobChangeOrder.updateMany({
      where: {
        id: orderId, privateProjectId: id, contractorId: actor.contractorId,
        customerId: actor.project.privateCustomer.id, status: "pending",
        customerReviewTokenHash: { not: null },
        privateProject: { id, homeownerId: null, privateCustomer: { id: actor.project.privateCustomer.id, contractorId: actor.contractorId } },
      },
      data: { customerReviewTokenHash: null, customerReviewExpiresAt: null, customerReviewEpoch: null },
    });
    if (result.count !== 1)
      return NextResponse.json({ error: "No active review link was found for this request." }, { status: 409, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error("[PRIVATE PROJECT CHANGE ORDER LINK] Revoke failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to revoke the customer review link." }, { status: 500, headers });
  }
}
