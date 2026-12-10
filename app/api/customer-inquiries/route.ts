import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { areCustomerInquiriesEnabled, INQUIRY_CONSENT_VERSION, parseCustomerInquiry } from "@/lib/contractor-crm/inquiries";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const MAX_BYTES = 16_000;

async function readBody(request: Request): Promise<unknown> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "") || !request.body) throw new Error("INVALID_BODY");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_BYTES) { await reader.cancel(); throw new Error("BODY_TOO_LARGE"); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export async function POST(request: Request) {
  if (!areCustomerInquiriesEnabled()) return NextResponse.json({ error: "Customer inquiries are unavailable." }, { status: 503 });
  let body: unknown;
  try { body = await readBody(request); } catch { return NextResponse.json({ error: "Invalid inquiry." }, { status: 400 }); }
  const input = parseCustomerInquiry(body);
  if (!input) return NextResponse.json({ error: "Check the inquiry details and consent." }, { status: 400 });
  try {
    const tokenHash = createHash("sha256").update(input.token).digest("hex");
    const result = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const link = await tx.contractorCustomerInquiryLink.findFirst({
        where: {
          tokenHash, consumedAt: null, expiresAt: { gt: now },
          contractor: { role: "contractor", isActive: true },
        },
        select: { contractorId: true },
      });
      if (!link) return false;
      const consumed = await tx.contractorCustomerInquiryLink.updateMany({
        where: { tokenHash, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now },
      });
      if (consumed.count !== 1) return false;
      const customer = await tx.contractorCustomer.create({
        data: { ...input.customer, contractorId: link.contractorId, homeownerId: null, source: "external",
          inquiryConsentAt: now, inquiryConsentVersion: INQUIRY_CONSENT_VERSION },
        select: { id: true },
      });
      if (process.env.CONTRACTOR_CUSTOMER_INQUIRY_NOTIFICATIONS_ENABLED === "true") {
        await tx.notification.create({
          data: {
            userId: link.contractorId, type: "customer_inquiry_received", title: "New private inquiry",
            message: "A customer inquiry was added to your private customers. Open your customer list to review it.",
            relatedId: customer.id, relatedType: "contractor_customer", read: false,
          },
        });
      }
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!result) return NextResponse.json({ error: "This inquiry link is invalid, expired or already used." }, { status: 410 });
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") {
      return NextResponse.json({ error: "The link changed. Please try again." }, { status: 409 });
    }
    console.error("[CUSTOMER INQUIRIES] Failed to submit", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to submit the inquiry. Contact the contractor separately." }, { status: 500 });
  }
}
