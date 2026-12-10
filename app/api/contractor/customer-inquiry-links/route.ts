import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { getCrmContractor } from "@/lib/contractor-crm/server";
import { areCustomerInquiriesEnabled } from "@/lib/contractor-crm/inquiries";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function isJsonRequest(request: Request): boolean {
  return /^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "");
}

export async function POST(request: Request) {
  if (!areCustomerInquiriesEnabled()) return NextResponse.json({ error: "Customer inquiries are unavailable." }, { status: 503 });
  if (!isJsonRequest(request)) return NextResponse.json({ error: "Invalid request." }, { status: 415 });
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    const token = randomBytes(32).toString("hex");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const created = await prisma.$transaction(async (tx) => {
      const count = await tx.contractorCustomerInquiryLink.count({
        where: { contractorId: actor.contractorId, createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) } },
      });
      if (count >= 10) return false;
      await tx.contractorCustomerInquiryLink.create({
        data: { tokenHash: createHash("sha256").update(token).digest("hex"), contractorId: actor.contractorId, expiresAt },
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!created) return NextResponse.json({ error: "Daily inquiry link limit reached." }, { status: 429 });
    return NextResponse.json({ token, expiresAt: expiresAt.toISOString() }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
      return NextResponse.json({ error: "Links changed. Please try again." }, { status: 409 });
    }
    console.error("[CUSTOMER INQUIRIES] Failed to create link", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to create an inquiry link." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  if (!areCustomerInquiriesEnabled()) return NextResponse.json({ error: "Customer inquiries are unavailable." }, { status: 503 });
  if (!isJsonRequest(request)) return NextResponse.json({ error: "Invalid request." }, { status: 415 });
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    await prisma.contractorCustomerInquiryLink.updateMany({
      where: { contractorId: actor.contractorId, consumedAt: null, expiresAt: { gt: new Date() } },
      data: { consumedAt: new Date() },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[CUSTOMER INQUIRIES] Failed to revoke links", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to revoke inquiry links." }, { status: 500 });
  }
}
