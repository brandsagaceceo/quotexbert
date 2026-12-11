import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { CUSTOMER_SOURCES, parseCustomerInput } from "@/lib/contractor-crm/policy";
import { areCustomerInquiriesEnabled, isInquiryConsentDatabaseReady } from "@/lib/contractor-crm/inquiries";
import { arePrivateCustomerProjectsEnabled } from "@/lib/contractor-crm/private-projects";
import { areCustomerFollowUpRemindersEnabled } from "@/lib/contractor-crm/customer-follow-up-reminders";
import { areCustomerNotesEnabled } from "@/lib/contractor-crm/customer-notes";
import { arePrivateProjectFinancesEnabled } from "@/lib/contractor-finances/server";
import { arePrivateProjectChangeOrdersEnabled } from "@/lib/job-change-orders";
import { arePrivateProjectCompletionsEnabled } from "@/lib/contractor-crm/project-completion";
import { getCrmContractor, readCrmBody } from "@/lib/contractor-crm/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request?: Request) {
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    const cursor = request ? new URL(request.url).searchParams.get("cursor") : null;
    if (cursor !== null && (!cursor || cursor.length > 200)) return NextResponse.json({ error: "Invalid customer cursor." }, { status: 400 });
    if (cursor) {
      const existing = await prisma.contractorCustomer.findFirst({ where: { id: cursor, contractorId: actor.contractorId }, select: { id: true } });
      if (!existing) return NextResponse.json({ error: "Customer list changed. Reload it to continue." }, { status: 409 });
    }
    const customers = await prisma.contractorCustomer.findMany({
      where: { contractorId: actor.contractorId },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: 101,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true, homeownerId: true, name: true, email: true, phone: true,
        source: true, status: true, notes: true, nextFollowUpAt: true, updatedAt: true,
        ...(isInquiryConsentDatabaseReady() ? { inquiryConsentAt: true, inquiryConsentVersion: true } : {}),
      },
    });
    const visible = customers.slice(0, 100);
    const followUpDeadline = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const followUps = await prisma.contractorCustomer.findMany({
      where: {
        contractorId: actor.contractorId,
        status: { in: ["new", "active"] },
        nextFollowUpAt: { lte: followUpDeadline },
      },
      orderBy: [{ nextFollowUpAt: "asc" }, { id: "asc" }],
      take: 21,
      select: {
        id: true, name: true, email: true, phone: true, source: true,
        status: true, notes: true, nextFollowUpAt: true,
      },
    });
    const homeownerIds = visible.flatMap((customer) => customer.homeownerId ? [customer.homeownerId] : []);
    const conversations = homeownerIds.length ? await prisma.conversation.findMany({
      where: {
        contractorId: actor.contractorId,
        homeownerId: { in: homeownerIds },
        job: { isSeeded: false },
      },
      orderBy: [{ lastMessageAt: "desc" }, { id: "asc" }],
      take: 201,
      select: { id: true, homeownerId: true, job: { select: { id: true, title: true, status: true } } },
    }) : [];
    return NextResponse.json({
      customers: visible.map(({ homeownerId, ...customer }) => ({
        ...customer,
        projects: homeownerId ? conversations.slice(0, 200).filter((conversation) => conversation.homeownerId === homeownerId)
          .map(({ id, job }) => ({ conversationId: id, job })) : [],
      })),
      hasMoreCustomers: customers.length > 100,
      nextCustomerCursor: customers.length > 100 ? visible[visible.length - 1]?.id ?? null : null,
      projectHistoryLimited: conversations.length > 200,
      followUps: followUps.slice(0, 20),
      hasMoreFollowUps: followUps.length > 20,
      externalInquiryEnabled: areCustomerInquiriesEnabled(),
      privateProjectsEnabled: arePrivateCustomerProjectsEnabled(),
      customerRemindersEnabled: areCustomerFollowUpRemindersEnabled(),
      customerNotesEnabled: areCustomerNotesEnabled(),
      privateProjectFinancesEnabled: arePrivateProjectFinancesEnabled(),
      privateProjectChangeOrdersEnabled: arePrivateProjectChangeOrdersEnabled(),
      privateProjectCompletionsEnabled: arePrivateProjectCompletionsEnabled(),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[CONTRACTOR CRM] Failed to load customers", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load private customers." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await getCrmContractor();
    if ("response" in actor) return actor.response;
    let body: unknown;
    try { body = await readCrmBody(request); } catch { return NextResponse.json({ error: "Invalid customer details." }, { status: 400 }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid customer details." }, { status: 400 });
    const input = body as Record<string, unknown>;
    const parsed = parseCustomerInput(input);
    const source = CUSTOMER_SOURCES.find((item) => item === input.source);
    if (!parsed || !source || (source === "quotexbert" && (typeof input.conversationId !== "string" || !input.conversationId || input.conversationId.length > 200)) ||
      (source !== "quotexbert" && input.conversationId !== undefined && input.conversationId !== "")) {
      return NextResponse.json({ error: "Check the customer details and project selection." }, { status: 400 });
    }
    let homeownerId: string | null = null;
    if (source === "quotexbert") {
      const conversation = await prisma.conversation.findFirst({
        where: { id: String(input.conversationId), contractorId: actor.contractorId, job: { isSeeded: false } },
        select: { homeownerId: true },
      });
      if (!conversation) return NextResponse.json({ error: "Project conversation not found." }, { status: 404 });
      homeownerId = conversation.homeownerId;
    }
    const customer = await prisma.contractorCustomer.create({
      data: { ...parsed, source, contractorId: actor.contractorId, homeownerId },
      select: { id: true },
    });
    return NextResponse.json({ id: customer.id }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "This QuoteXbert customer already has a private record." }, { status: 409 });
    }
    console.error("[CONTRACTOR CRM] Failed to create customer", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to save the private customer." }, { status: 500 });
  }
}
