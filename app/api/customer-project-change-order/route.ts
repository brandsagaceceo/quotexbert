import { NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { arePrivateProjectChangeOrdersEnabled, getPrivateProjectChangeOrderLinkEpoch } from "@/lib/job-change-orders";
import { hashPrivateCustomerToken } from "@/lib/contractor-crm/private-customer-token";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const invalid = () => NextResponse.json({ error: "This review link is invalid, expired or no longer current." }, { status: 410, headers });

export async function POST(request: Request) {
  try {
    if (!arePrivateProjectChangeOrdersEnabled())
      return NextResponse.json({ error: "Private project change orders are unavailable." }, { status: 503, headers });
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? ""))
      return NextResponse.json({ error: "Invalid review request." }, { status: 415, headers });
    const body = await readBoundedJson(request, 4096);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return NextResponse.json({ error: "Invalid review request." }, { status: 400, headers });
    const input = body as Record<string, unknown>;
    if ((input.action !== "preview" && input.action !== "approve" && input.action !== "reject") ||
        typeof input.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(input.token))
      return NextResponse.json({ error: "Invalid review request." }, { status: 400, headers });
    const linkEpoch = getPrivateProjectChangeOrderLinkEpoch();
    if (!linkEpoch) return invalid();
    const tokenHash = hashPrivateCustomerToken(input.token);
    const order = await prisma.jobChangeOrder.findUnique({
      where: { customerReviewTokenHash: tokenHash },
      select: {
        id: true, status: true, title: true, scope: true, scheduleImpact: true, amountDeltaCents: true,
        materialsDeltaCents: true, labourDeltaCents: true, timelineDeltaDays: true,
        privateProjectId: true, contractorId: true, customerId: true, projectVersion: true, customerVersion: true,
        customerReviewTokenHash: true, customerReviewExpiresAt: true, customerReviewEpoch: true,
        privateProject: {
          select: {
            id: true, status: true, homeownerId: true, updatedAt: true,
            privateCustomer: { select: { id: true, contractorId: true, updatedAt: true } },
          },
        },
      },
    });
    const now = new Date();
    const project = order?.privateProject;
    const customer = project?.privateCustomer;
    if (!order || order.status !== "pending" || !order.privateProjectId || !order.customerId ||
        !order.projectVersion || !order.customerVersion || !order.customerReviewExpiresAt ||
        order.customerReviewExpiresAt <= now || order.customerReviewEpoch !== linkEpoch ||
        !project || !customer || project.homeownerId !== null || project.status !== "draft" ||
        project.id !== order.privateProjectId || customer.id !== order.customerId ||
        customer.contractorId !== order.contractorId ||
        project.updatedAt.getTime() !== order.projectVersion.getTime() ||
        customer.updatedAt.getTime() !== order.customerVersion.getTime()) return invalid();

    if (input.action === "preview") {
      return NextResponse.json({
        order: {
          title: order.title, scope: order.scope, scheduleImpact: order.scheduleImpact,
          amountDeltaCents: order.amountDeltaCents, materialsDeltaCents: order.materialsDeltaCents,
          labourDeltaCents: order.labourDeltaCents, timelineDeltaDays: order.timelineDeltaDays,
        },
      }, { headers });
    }

    const result = await prisma.jobChangeOrder.updateMany({
      where: {
        id: order.id, status: "pending", privateProjectId: order.privateProjectId,
        contractorId: order.contractorId, customerId: order.customerId,
        projectVersion: order.projectVersion, customerVersion: order.customerVersion,
        customerReviewTokenHash: tokenHash, customerReviewExpiresAt: { gt: now }, customerReviewEpoch: linkEpoch,
        privateProject: {
          id: order.privateProjectId, homeownerId: null, status: "draft", updatedAt: order.projectVersion,
          privateCustomer: {
            id: order.customerId, contractorId: order.contractorId, updatedAt: order.customerVersion,
          },
        },
      },
      data: {
        status: input.action === "approve" ? "approved" : "rejected",
        respondedById: null, respondedAt: now,
        customerReviewTokenHash: null, customerReviewExpiresAt: null, customerReviewEpoch: null,
      },
    });
    if (result.count !== 1) return invalid();
    return NextResponse.json({ success: true, decision: input.action }, { headers });
  } catch (error) {
    console.error("[CUSTOMER PROJECT CHANGE ORDER] Review failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to process the review. Contact the contractor separately." }, { status: 500, headers });
  }
}
