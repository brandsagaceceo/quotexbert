import { NextResponse } from "next/server";
import { isContractorCrmEnabled } from "@/lib/contractor-crm/policy";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export async function getCrmContractor() {
  if (!isContractorCrmEnabled()) {
    return { response: NextResponse.json({ error: "Private customer records are not enabled." }, { status: 503 }) };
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
  return { contractorId: user.id };
}

export async function readCrmBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > 20_000) throw new Error("CUSTOMER_BODY_TOO_LARGE");
  return JSON.parse(text);
}
