import { NextResponse } from "next/server";
import { areContractorFinancesEnabled } from "@/lib/contractor-finances/policy";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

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
