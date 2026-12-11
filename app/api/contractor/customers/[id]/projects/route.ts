import { NextResponse } from "next/server";
import { arePrivateCustomerProjectsEnabled, parsePrivateProject } from "@/lib/contractor-crm/private-projects";
import { arePrivateProjectCompletionsEnabled } from "@/lib/contractor-crm/project-completion";
import { getCrmContractor, readCrmBody } from "@/lib/contractor-crm/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

async function customerActor(id: string): Promise<{ response: NextResponse } | { contractorId: string; customerId: string }> {
  if (!arePrivateCustomerProjectsEnabled()) return { response: NextResponse.json({ error: "Private customer projects are not enabled." }, { status: 503 }) };
  const actor = await getCrmContractor();
  if ("response" in actor && actor.response) return { response: actor.response };
  const customer = await prisma.contractorCustomer.findFirst({ where: { id, contractorId: actor.contractorId }, select: { id: true } });
  if (!customer) return { response: NextResponse.json({ error: "Customer not found." }, { status: 404 }) };
  return { contractorId: actor.contractorId, customerId: customer.id };
}

export async function GET(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await customerActor(id);
    if ("response" in actor) return actor.response;
    const completionsEnabled = arePrivateProjectCompletionsEnabled();
    const projects = await prisma.savedProject.findMany({
      where: { homeownerId: null, privateCustomerId: actor.customerId, privateCustomer: { contractorId: actor.contractorId } },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 101,
      select: {
        id: true, title: true, description: true, category: true, status: true,
        ...(completionsEnabled ? {
          contractorCompletions: {
            where: { status: "confirmed" }, orderBy: [{ confirmedAt: "desc" }, { id: "desc" }], take: 1,
            select: { completionDate: true, confirmedAt: true },
          },
        } : {}),
      },
    });
    return NextResponse.json({
      projects: projects.slice(0, 100).map((project) => {
        const { contractorCompletions, ...details } = project;
        return {
          ...details,
          completion: completionsEnabled ? contractorCompletions?.[0] ?? null : null,
        };
      }),
      hasMore: projects.length > 100,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[PRIVATE CUSTOMER PROJECTS] Failed to load", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load private projects." }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await customerActor(id);
    if ("response" in actor) return actor.response;
    let body: unknown;
    try { body = await readCrmBody(request); } catch { return NextResponse.json({ error: "Invalid project details." }, { status: 400 }); }
    const input = parsePrivateProject(body);
    if (!input || input.status !== "draft") return NextResponse.json({ error: "Check the project details." }, { status: 400 });
    const project = await prisma.savedProject.create({
      data: { ...input, homeownerId: null, privateCustomerId: actor.customerId },
      select: { id: true },
    });
    return NextResponse.json(project, { status: 201 });
  } catch (error) {
    console.error("[PRIVATE CUSTOMER PROJECTS] Failed to create", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to save the private project." }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const actor = await customerActor(id);
    if ("response" in actor) return actor.response;
    let body: unknown;
    try { body = await readCrmBody(request); } catch { return NextResponse.json({ error: "Invalid project details." }, { status: 400 }); }
    const input = parsePrivateProject(body);
    const projectId = body && typeof body === "object" && "projectId" in body ? body.projectId : null;
    if (!input || typeof projectId !== "string" || !projectId || projectId.length > 200) return NextResponse.json({ error: "Check the project details." }, { status: 400 });
    const result = await prisma.savedProject.updateMany({
      where: { id: projectId, homeownerId: null, privateCustomerId: actor.customerId, privateCustomer: { contractorId: actor.contractorId } },
      data: input,
    });
    if (result.count !== 1) return NextResponse.json({ error: "Project not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PRIVATE CUSTOMER PROJECTS] Failed to update", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to update the private project." }, { status: 500 });
  }
}
