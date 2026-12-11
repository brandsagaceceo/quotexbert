import { NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { hashPrivateCustomerToken } from "@/lib/contractor-crm/private-customer-token";
import {
  arePrivateProjectCompletionsEnabled,
  getPrivateProjectCompletionLinkEpoch,
  parsePrivateProjectCompletionNotes,
} from "@/lib/contractor-crm/project-completion";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
const invalid = () => NextResponse.json(
  { error: "This confirmation link is invalid, expired or no longer current." },
  { status: 410, headers },
);

export async function POST(request: Request) {
  try {
    if (!arePrivateProjectCompletionsEnabled())
      return NextResponse.json({ error: "Customer project completion confirmation is unavailable." }, { status: 503, headers });
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? ""))
      return NextResponse.json({ error: "Invalid confirmation request." }, { status: 415, headers });
    const body = await readBoundedJson(request, 4096);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return NextResponse.json({ error: "Invalid confirmation request." }, { status: 400, headers });
    const input = body as Record<string, unknown>;
    if (!["preview", "confirm", "request_changes"].includes(String(input.action)) ||
        typeof input.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(input.token))
      return NextResponse.json({ error: "Invalid confirmation request." }, { status: 400, headers });
    const customerNotes = input.action === "request_changes"
      ? parsePrivateProjectCompletionNotes(input.customerNotes, true)
      : null;
    if (input.action === "request_changes" && customerNotes === null)
      return NextResponse.json({ error: "Describe the outstanding work or deficiencies before submitting." }, { status: 400, headers });
    if (input.action !== "request_changes" && input.customerNotes !== undefined)
      return NextResponse.json({ error: "Invalid confirmation request." }, { status: 400, headers });

    const linkEpoch = getPrivateProjectCompletionLinkEpoch();
    if (!linkEpoch) return invalid();
    const tokenHash = hashPrivateCustomerToken(input.token);
    const record = await prisma.contractorPrivateProjectCompletion.findUnique({
      where: { tokenHash },
      select: {
        id: true, projectId: true, customerId: true, contractorId: true, projectLockId: true,
        status: true, projectVersion: true, customerVersion: true, completionDate: true,
        contractorNotes: true, linkEpoch: true, expiresAt: true, tokenHash: true,
      },
    });
    if (!record || record.status !== "pending" || record.projectLockId !== record.projectId ||
        record.linkEpoch !== linkEpoch || !record.expiresAt || record.expiresAt <= new Date())
      return invalid();
    const currentScope = {
      id: record.id,
      projectId: record.projectId,
      customerId: record.customerId,
      contractorId: record.contractorId,
      projectLockId: record.projectId,
      status: "pending",
      projectVersion: record.projectVersion,
      customerVersion: record.customerVersion,
      tokenHash,
      linkEpoch,
      expiresAt: { gt: new Date() },
      project: {
        id: record.projectId, homeownerId: null, status: "draft", updatedAt: record.projectVersion,
        privateCustomer: {
          id: record.customerId, updatedAt: record.customerVersion, contractorId: record.contractorId,
          contractor: { role: "contractor", isActive: true },
        },
      },
    };
    if (input.action === "preview") {
      const current = await prisma.contractorPrivateProjectCompletion.findFirst({
        where: currentScope,
        select: {
          completionDate: true, contractorNotes: true,
          project: { select: { title: true, category: true } },
        },
      });
      if (!current) return invalid();
      return NextResponse.json({
        project: current.project,
        completionDate: current.completionDate,
        contractorNotes: current.contractorNotes,
      }, { headers });
    }

    const now = new Date();
    const result = await prisma.contractorPrivateProjectCompletion.updateMany({
      where: currentScope,
      data: input.action === "confirm"
        ? {
          status: "confirmed",
          respondedAt: now, confirmedAt: now,
          tokenHash: null, expiresAt: null, linkEpoch: null,
        }
        : {
          status: "changes_requested", projectLockId: null,
          customerNotes, respondedAt: now,
          tokenHash: null, expiresAt: null, linkEpoch: null,
        },
    });
    if (result.count !== 1) return invalid();
    return input.action === "confirm"
      ? NextResponse.json({ confirmed: true }, { headers })
      : NextResponse.json({ changesRequested: true }, { headers });
  } catch (error) {
    console.error("[PRIVATE PROJECT COMPLETION LINK] Processing failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to process the response. Contact the contractor separately." }, { status: 500, headers });
  }
}
