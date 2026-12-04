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
      return NextResponse.json(
        { error: "Request body must be valid JSON." },
        { status: 400 },
      );
    }
    const body = parsedBody.value;
    const purchaseId =
      body && typeof body === "object" && "purchaseId" in body
        ? body.purchaseId
        : undefined;
    if (typeof purchaseId !== "string" || !purchaseId.trim()) {
      return NextResponse.json(
        { error: "An AI credit purchase ID is required." },
        { status: 400 },
      );
    }
    const purchase = await prisma.aiCreditPurchase.findFirst({
      where: { id: purchaseId, contractorId: actor.id },
    });
    if (!purchase) {
      return NextResponse.json(
        { error: "AI credit purchase not found." },
        { status: 404 },
      );
    }
    if (purchase.status !== "pending" || !purchase.checkoutSessionId) {
      return NextResponse.json(
        { error: "This AI credit checkout is already closed or not ready." },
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
    await prisma.aiCreditPurchase.updateMany({
      where: { id: purchase.id, status: "pending" },
      data: { status: "expired", failureReason: "cancelled_by_contractor" },
    });
    return NextResponse.json({ success: true, status: "expired" });
  } catch (error) {
    console.error("Could not cancel AI credit checkout:", error);
    return NextResponse.json(
      { error: "Unable to cancel AI credit checkout." },
      { status: 500 },
    );
  }
}
