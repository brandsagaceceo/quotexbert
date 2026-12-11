import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json-body";
import { getCrmContractor } from "@/lib/contractor-crm/server";
import { createPrivateCustomerToken } from "@/lib/contractor-crm/private-customer-token";
import {
  arePrivateProjectCompletionsEnabled,
  getPrivateProjectCompletionLinkEpoch,
  parsePrivateProjectCompletionDate,
  parsePrivateProjectCompletionNotes,
} from "@/lib/contractor-crm/project-completion";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

async function authorize(projectId: string) {
  if (!arePrivateProjectCompletionsEnabled())
    return { response: NextResponse.json({ error: "Private project completion confirmation is not enabled." }, { status: 503, headers }) };
  const actor = await getCrmContractor();
  if ("response" in actor && actor.response) return actor;
  const project = await prisma.savedProject.findFirst({
    where: {
      id: projectId, homeownerId: null,
      privateCustomer: { contractorId: actor.contractorId, contractor: { role: "contractor", isActive: true } },
    },
    select: {
      id: true, status: true, updatedAt: true,
      privateCustomer: { select: { id: true, updatedAt: true, contractorId: true } },
    },
  });
  if (!project?.privateCustomer || project.privateCustomer.contractorId !== actor.contractorId)
    return { response: NextResponse.json({ error: "Private project not found." }, { status: 404, headers }) };
  return { contractorId: actor.contractorId, project: { ...project, privateCustomer: project.privateCustomer } };
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if ("response" in actor) return actor.response;
    const cursor = new URL(request.url).searchParams.get("cursor");
    const recordWhere = { projectId: id, customerId: actor.project.privateCustomer.id, contractorId: actor.contractorId };
    if (cursor && (cursor.length > 200 || !await prisma.contractorPrivateProjectCompletion.findFirst({
      where: { id: cursor, ...recordWhere }, select: { id: true },
    })))
      return NextResponse.json({ error: "Invalid completion-history cursor." }, { status: 400, headers });
    const records = await prisma.contractorPrivateProjectCompletion.findMany({
      where: recordWhere,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 101,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true, status: true, completionDate: true, contractorNotes: true, customerNotes: true,
        createdAt: true, respondedAt: true, confirmedAt: true, projectVersion: true, customerVersion: true,
        customerId: true, projectLockId: true, tokenHash: true, linkEpoch: true, expiresAt: true,
      },
    });
    const epoch = getPrivateProjectCompletionLinkEpoch();
    const currentTime = new Date();
    const visible = records.slice(0, 100).map((record) => {
      const current = actor.project.status === "draft" &&
        record.customerId === actor.project.privateCustomer.id &&
        record.projectVersion.getTime() === actor.project.updatedAt.getTime() &&
        record.customerVersion.getTime() === actor.project.privateCustomer.updatedAt.getTime();
      const linkActive = current && record.status === "pending" && record.projectLockId === id &&
        record.tokenHash !== null && record.linkEpoch === epoch &&
        record.expiresAt !== null && record.expiresAt > currentTime;
      return {
        id: record.id, status: record.status, completionDate: record.completionDate,
        contractorNotes: record.contractorNotes, customerNotes: record.customerNotes,
        createdAt: record.createdAt, respondedAt: record.respondedAt, confirmedAt: record.confirmedAt,
        current, linkActive,
        canIssueLink: current && record.status === "pending" && !linkActive,
        canWithdraw: record.status === "pending" && record.projectLockId === id,
        linkExpiresAt: linkActive ? record.expiresAt : null,
      };
    });
    const pending = await prisma.contractorPrivateProjectCompletion.findFirst({
      where: { ...recordWhere, projectLockId: id },
      select: { id: true },
    });
    const canCreate = actor.project.status === "draft" && !pending;
    return NextResponse.json({
      completions: visible,
      canCreate,
      nextCursor: records.length > 100 ? visible[99]?.id : null,
    }, { headers });
  } catch (error) {
    console.error("[PRIVATE PROJECT COMPLETION] Load failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load project completion history." }, { status: 500, headers });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if ("response" in actor) return actor.response;
    if (actor.project.status !== "draft")
      return NextResponse.json({ error: "Archived private projects are read only." }, { status: 409, headers });
    const body = await readBoundedJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return NextResponse.json({ error: "Check the completion request." }, { status: 400, headers });
    const input = body as Record<string, unknown>;
    const linkEpoch = getPrivateProjectCompletionLinkEpoch();
    if (!linkEpoch)
      return NextResponse.json({ error: "Customer confirmation links are not configured." }, { status: 503, headers });
    const token = createPrivateCustomerToken();

    if (input.completionId !== undefined) {
      if (typeof input.completionId !== "string" || !input.completionId || input.completionId.length > 200)
        return NextResponse.json({ error: "Choose a pending completion request." }, { status: 400, headers });
      const existing = await prisma.contractorPrivateProjectCompletion.findFirst({
        where: {
          id: input.completionId, projectId: id, customerId: actor.project.privateCustomer.id,
          contractorId: actor.contractorId, status: "pending", projectLockId: id,
          projectVersion: actor.project.updatedAt, customerVersion: actor.project.privateCustomer.updatedAt,
        },
        select: { id: true, tokenHash: true, expiresAt: true, linkEpoch: true, updatedAt: true },
      });
      if (!existing)
        return NextResponse.json({ error: "The pending request is no longer current." }, { status: 409, headers });
      if (existing.tokenHash && existing.expiresAt && existing.expiresAt > new Date() && existing.linkEpoch === linkEpoch)
        return NextResponse.json({ error: "An active confirmation link already exists." }, { status: 409, headers });
      const issued = await prisma.contractorPrivateProjectCompletion.updateMany({
        where: {
          id: existing.id, projectId: id, customerId: actor.project.privateCustomer.id,
          contractorId: actor.contractorId, projectLockId: id, status: "pending",
          projectVersion: actor.project.updatedAt, customerVersion: actor.project.privateCustomer.updatedAt,
          updatedAt: existing.updatedAt, tokenHash: existing.tokenHash,
          project: {
            id, homeownerId: null, status: "draft", updatedAt: actor.project.updatedAt,
            privateCustomer: {
              id: actor.project.privateCustomer.id, contractorId: actor.contractorId,
              updatedAt: actor.project.privateCustomer.updatedAt,
            },
          },
        },
        data: { tokenHash: token.tokenHash, expiresAt: token.expiresAt, linkEpoch },
      });
      if (issued.count !== 1)
        return NextResponse.json({ error: "The project or request changed. Reload and review it." }, { status: 409, headers });
      return NextResponse.json({ completionId: existing.id, token: token.token, expiresAt: token.expiresAt }, { headers });
    }

    const completionDate = parsePrivateProjectCompletionDate(input.completionDate);
    const contractorNotes = parsePrivateProjectCompletionNotes(input.contractorNotes);
    if (!completionDate || completionDate > new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z") ||
        contractorNotes === null)
      return NextResponse.json({ error: "Enter a valid completed-on date and notes up to 2,000 characters." }, { status: 400, headers });
    const outcome = await prisma.$transaction(async (tx) => {
      const current = await tx.savedProject.findFirst({
        where: {
          id, homeownerId: null, status: "draft", updatedAt: actor.project.updatedAt,
          privateCustomer: {
            id: actor.project.privateCustomer.id, contractorId: actor.contractorId,
            updatedAt: actor.project.privateCustomer.updatedAt,
          },
        },
        select: { id: true },
      });
      if (!current) return { kind: "changed" as const };
      const existing = await tx.contractorPrivateProjectCompletion.findFirst({
        where: { projectId: id, customerId: actor.project.privateCustomer.id, contractorId: actor.contractorId, projectLockId: id },
        select: { status: true },
      });
      if (existing) return { kind: existing.status === "confirmed" ? "confirmed" as const : "pending" as const };
      const record = await tx.contractorPrivateProjectCompletion.create({
        data: {
          projectId: id, customerId: actor.project.privateCustomer.id, contractorId: actor.contractorId,
          projectLockId: id, status: "pending",
          projectVersion: actor.project.updatedAt, customerVersion: actor.project.privateCustomer.updatedAt,
          completionDate, contractorNotes,
          tokenHash: token.tokenHash, expiresAt: token.expiresAt, linkEpoch,
        },
        select: { id: true },
      });
      return { kind: "created" as const, id: record.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (outcome.kind === "confirmed")
      return NextResponse.json({ error: "This private project has already been confirmed complete." }, { status: 409, headers });
    if (outcome.kind !== "created")
      return NextResponse.json({ error: "A completion request is already pending or the project changed." }, { status: 409, headers });
    return NextResponse.json({ completionId: outcome.id, token: token.token, expiresAt: token.expiresAt }, { status: 201, headers });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code))
      return NextResponse.json({ error: "A completion request is already pending or the project changed. Reload and review it." }, { status: 409, headers });
    console.error("[PRIVATE PROJECT COMPLETION] Request failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to create the customer completion request." }, { status: 500, headers });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await authorize(id);
    if ("response" in actor) return actor.response;
    const body = await readBoundedJson(request);
    const completionId = body && typeof body === "object" && "completionId" in body ? body.completionId : null;
    if (typeof completionId !== "string" || !completionId || completionId.length > 200)
      return NextResponse.json({ error: "Choose a pending completion request." }, { status: 400, headers });
    const now = new Date();
    const result = await prisma.contractorPrivateProjectCompletion.updateMany({
      where: {
        id: completionId, projectId: id, customerId: actor.project.privateCustomer.id,
        contractorId: actor.contractorId, projectLockId: id, status: "pending",
      },
      data: {
        status: "withdrawn", projectLockId: null, respondedAt: now,
        tokenHash: null, expiresAt: null, linkEpoch: null,
      },
    });
    if (result.count !== 1)
      return NextResponse.json({ error: "The request changed or is no longer available." }, { status: 409, headers });
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    console.error("[PRIVATE PROJECT COMPLETION] Withdrawal failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to withdraw the completion request." }, { status: 500, headers });
  }
}
