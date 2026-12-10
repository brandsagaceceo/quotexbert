import { NextResponse } from "next/server";
import { areContractorFinancesEnabled, areContractorReceiptsEnabled } from "@/lib/contractor-finances/policy";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import { getCrmContractor } from "@/lib/contractor-crm/server";
import { arePrivateCustomerProjectsEnabled } from "@/lib/contractor-crm/private-projects";

export async function getFinancialJob(jobId: string) {
  if (!areContractorFinancesEnabled()) {
    return { response: NextResponse.json({ error: "Job finances are not enabled." }, { status: 503 }) };
  }
  const auth = await resolveAuthUser();
  if ("error" in auth) return { response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  const user = await prisma.user.findUnique({
    where: { id: auth.user.dbUserId },
    select: { id: true, role: true, isActive: true },
  });
  if (!user || user.role !== "contractor" || !user.isActive) {
    return { response: NextResponse.json({ error: "An active contractor account is required." }, { status: 403 }) };
  }
  const job = await prisma.lead.findFirst({
    where: {
      id: jobId, isSeeded: false,
      OR: [{ acceptedById: user.id }, { acceptedById: null, contractorId: user.id }],
    },
    select: { id: true, title: true },
  });
  if (!job) return { response: NextResponse.json({ error: "Job not found." }, { status: 404 }) };
  return { contractorId: user.id, job };
}

export async function readFinancialBody(request: Request): Promise<unknown> {
  const body = await request.text();
  if (body.length > 2000) throw new Error("FINANCIAL_BODY_TOO_LARGE");
  return JSON.parse(body);
}

export function arePrivateProjectFinancesEnabled(): boolean {
  return areContractorFinancesEnabled() && arePrivateCustomerProjectsEnabled() &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_FINANCES_ENABLED === "true" &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_FINANCES_DATABASE_READY === "true";
}

export function arePrivateProjectReceiptsEnabled(): boolean {
  return arePrivateProjectFinancesEnabled() && areContractorReceiptsEnabled() &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_ENABLED === "true" &&
    process.env.CONTRACTOR_CUSTOMER_PROJECT_RECEIPTS_RETENTION_READY === "true";
}

export async function getFinancialProject(projectId: string): Promise<
  { response: NextResponse } | { contractorId: string; project: { id: string; title: string; contractorQuotedValueCents: number | null } }
> {
  if (!arePrivateProjectFinancesEnabled()) {
    return { response: NextResponse.json({ error: "Private project finances are not enabled." }, { status: 503 }) };
  }
  const actor = await getCrmContractor();
  if ("response" in actor && actor.response) return { response: actor.response };
  const project = await prisma.savedProject.findFirst({
    where: { id: projectId, homeownerId: null, privateCustomer: { contractorId: actor.contractorId } },
    select: { id: true, title: true, contractorQuotedValueCents: true },
  });
  if (!project) return { response: NextResponse.json({ error: "Private project not found." }, { status: 404 }) };
  return { contractorId: actor.contractorId, project };
}
