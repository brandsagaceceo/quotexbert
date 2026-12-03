import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { resolveAuthUser } from "@/lib/server-auth";
import { readJsonRequest } from "@/lib/request-json";

export async function POST(request: NextRequest) {
  try {
    const authResult = await resolveAuthUser();
    if ("error" in authResult) {
      return NextResponse.json(
        { error: authResult.error },
        { status: authResult.status },
      );
    }
    const actor = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      select: { id: true, role: true, isActive: true },
    });
    if (!actor || actor.role !== "contractor" || !actor.isActive) {
      return NextResponse.json(
        { error: "Active contractor access is required." },
        { status: 403 },
      );
    }

    const parsedBody = await readJsonRequest(request);
    if (!parsedBody.ok) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const body = parsedBody.value;
    const attemptId =
      body && typeof body === "object" && "attemptId" in body
        ? body.attemptId
        : undefined;
    if (typeof attemptId !== "string" || !attemptId.trim()) {
      return NextResponse.json(
        { error: "A trade checkout attempt ID is required." },
        { status: 400 },
      );
    }
    const attempt = await prisma.contractorTradeCheckoutAttempt.findFirst({
      where: { id: attemptId, contractorId: actor.id },
    });
    if (!attempt) {
      return NextResponse.json(
        { error: "Trade checkout attempt not found." },
        { status: 404 },
      );
    }
    if (attempt.status !== "pending" || !attempt.checkoutSessionId) {
      return NextResponse.json(
        { error: "This trade checkout is already closed or not ready to cancel." },
        { status: 409 },
      );
    }

    const session = await stripe.checkout.sessions.retrieve(
      attempt.checkoutSessionId,
    );
    if (
      session.metadata?.checkoutAttemptId !== attempt.id ||
      session.metadata?.contractorId !== actor.id
    ) {
      return NextResponse.json(
        { error: "Checkout ownership could not be verified." },
        { status: 409 },
      );
    }
    if (session.status === "complete") {
      return NextResponse.json(
        { error: "Checkout is complete and cannot be cancelled." },
        { status: 409 },
      );
    }
    if (session.status === "open") {
      await stripe.checkout.sessions.expire(session.id);
    }
    await prisma.contractorTradeCheckoutAttempt.updateMany({
      where: { id: attempt.id, contractorId: actor.id, status: "pending" },
      data: { status: "expired", pendingTradeKey: null },
    });
    return NextResponse.json({ success: true, status: "expired" });
  } catch (error) {
    console.error("Could not cancel trade subscription checkout:", error);
    return NextResponse.json(
      { error: "Unable to cancel trade subscription checkout." },
      { status: 500 },
    );
  }
}
