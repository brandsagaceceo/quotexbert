import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { areAutoPilotConversationPausesEnabled } from "@/lib/contractor-autopilot/conversation-pause";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

async function actor() {
  const auth = await resolveAuthUser();
  if ("error" in auth) return { response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  const user = await prisma.user.findUnique({ where: { id: auth.user.dbUserId }, select: { id: true, role: true, isActive: true } });
  if (!user || user.role !== "contractor" || !user.isActive) return { response: NextResponse.json({ error: "An active contractor account is required." }, { status: 403 }) };
  return { contractorId: user.id };
}
const unavailable = () => NextResponse.json({ error: "Conversation takeover is unavailable." }, { status: 503 });

export async function GET(_request: Request, { params }: Context) {
  if (!areAutoPilotConversationPausesEnabled()) return unavailable();
  try {
    const user = await actor();
    if ("response" in user) return user.response;
    const { id } = await params;
    const conversation = await prisma.conversation.findFirst({
      where: { id, contractorId: user.contractorId, job: { isSeeded: false } }, select: { id: true },
    });
    if (!conversation) return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    const pause = await prisma.contractorAutoPilotConversationPause.findUnique({ where: { conversationId: id }, select: { paused: true } });
    return NextResponse.json({ paused: pause?.paused ?? false }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[AUTOPILOT TAKEOVER] Failed to load", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to load takeover status." }, { status: 500 });
  }
}

export async function PUT(request: Request, { params }: Context) {
  if (!areAutoPilotConversationPausesEnabled()) return unavailable();
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return NextResponse.json({ error: "Invalid request." }, { status: 415 });
  try {
    const user = await actor();
    if ("response" in user) return user.response;
    const { id } = await params;
    let input: unknown;
    try { input = await request.json(); } catch { return NextResponse.json({ error: "Invalid takeover status." }, { status: 400 }); }
    if (!input || typeof input !== "object" || Array.isArray(input) || typeof (input as Record<string, unknown>).paused !== "boolean") {
      return NextResponse.json({ error: "Invalid takeover status." }, { status: 400 });
    }
    const paused = (input as { paused: boolean }).paused;
    const saved = await prisma.$transaction(async (tx) => {
      const conversation = await tx.conversation.findFirst({
        where: { id, contractorId: user.contractorId, job: { isSeeded: false } }, select: { id: true },
      });
      if (!conversation) return false;
      await tx.contractorAutoPilotConversationPause.upsert({
        where: { conversationId: id },
        create: { conversationId: id, contractorId: user.contractorId, paused },
        update: { contractorId: user.contractorId, paused, revision: { increment: 1 } },
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!saved) return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    return NextResponse.json({ paused });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2034" || error.code === "P2002")) {
      return NextResponse.json({ error: "Conversation status changed. Reload and try again." }, { status: 409 });
    }
    console.error("[AUTOPILOT TAKEOVER] Failed to save", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to update takeover status." }, { status: 500 });
  }
}
