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
    const purchaseId =
      body && typeof body === "object" && "purchaseId" in body
        ? body.purchaseId
        : undefined;
    if (typeof purchaseId !== "string" || !purchaseId.trim()) {
      return NextResponse.json(
        { error: "A credit purchase ID is required." },
        { status: 400 },
      );
    }
    const purchase = await prisma.leadCreditPurchase.findFirst({
      where: { id: purchaseId, contractorId: actor.id },
    });
    if (!purchase) {
      return NextResponse.json({ error: "Credit purchase not found." }, { status: 404 });
    }
    if (purchase.status !== "pending") {
      return NextResponse.json(
        { error: "This credit checkout is already closed." },
        { status: 409 },
      );
    }
    if (!purchase.checkoutSessionId) {
      return NextResponse.json(
        { error: "The credit checkout session is not ready to cancel." },
        { status: 409 },
      );
    }

    const session = await stripe.checkout.sessions.retrieve(
      purchase.checkoutSessionId,
    );
    if (
      session.metadata?.purchaseId !== purchase.id ||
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
    await prisma.leadCreditPurchase.updateMany({
      where: { id: purchase.id, status: "pending" },
      data: { status: "expired", failureReason: "cancelled_by_contractor" },
    });
    return NextResponse.json({ success: true, status: "expired" });
  } catch (error) {
    console.error("Could not cancel lead-credit checkout:", error);
    return NextResponse.json(
      { error: "Unable to cancel credit checkout." },
      { status: 500 },
    );
  }
}
