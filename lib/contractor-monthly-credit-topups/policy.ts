import { createHash } from "node:crypto";
import { PROPOSED_UNIVERSAL_CREDIT_PACKAGES } from "@/lib/proposed-contractor-plans";
import { validateUniversalCreditPurchaseAllocation } from "@/lib/universal-credit-allocation";

export function getMonthlyCreditTopUpNotificationId(
  eventType: "success" | "payment-failed" | "canceled",
  eventId: string,
): string {
  if (!/^[a-z0-9_:-]{1,255}$/i.test(eventId)) {
    throw new Error("MONTHLY_TOP_UP_NOTIFICATION_EVENT_INVALID");
  }
  const digest = createHash("sha256")
    .update(`${eventType}:${eventId}`)
    .digest("hex");
  return `monthly-credit-top-up-${digest}`;
}

export function resolveMonthlyCreditTopUp(input: {
  priceCad: number;
  leadCredits: number;
  aiCredits: number;
}) {
  const creditPackage = PROPOSED_UNIVERSAL_CREDIT_PACKAGES.find(
    (candidate) => candidate.priceCad === input.priceCad,
  );
  if (!creditPackage) {
    throw new Error("MONTHLY_TOP_UP_PACKAGE_INVALID");
  }
  try {
    validateUniversalCreditPurchaseAllocation(
      creditPackage.credits,
      input.leadCredits,
      input.aiCredits,
    );
  } catch {
    throw new Error("MONTHLY_TOP_UP_ALLOCATION_INVALID");
  }
  return {
    priceCad: creditPackage.priceCad,
    totalCredits: creditPackage.credits,
    leadCredits: input.leadCredits,
    aiCredits: input.aiCredits,
  };
}

export function isAuthorizedMonthlyTopUpInvoice(input: {
  currency: string | null | undefined;
  amountPaid: number | null | undefined;
  subtotal: number | null | undefined;
  priceCad: number;
  billingReason: string | null | undefined;
  paid: boolean;
}): boolean {
  return (
    input.paid &&
    input.currency?.toLowerCase() === "cad" &&
    typeof input.amountPaid === "number" &&
    Number.isSafeInteger(input.amountPaid) &&
    typeof input.subtotal === "number" &&
    Number.isSafeInteger(input.subtotal) &&
    input.subtotal === input.priceCad * 100 &&
    input.amountPaid >= input.subtotal &&
    (input.billingReason === "subscription_create" ||
      input.billingReason === "subscription_cycle")
  );
}
