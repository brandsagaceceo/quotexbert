import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyAiHqRelayRequest } from "@/lib/ai-hq-relay-auth";

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

export async function authorizeAiHqRelayRequest(
  request: Request,
  body: string,
): Promise<NextResponse | null> {
  const authorization = verifyAiHqRelayRequest(request, body);
  if (!authorization.authorized) {
    return NextResponse.json(
      { error: authorization.configurationMissing ? "Relay is not configured" : "Unauthorized" },
      {
        status: authorization.configurationMissing ? 503 : 401,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  const now = new Date();
  await prisma.aiHqRelayNonce.deleteMany({
    where: { expiresAt: { lt: now } },
  });
  try {
    await prisma.aiHqRelayNonce.create({
      data: { nonce: authorization.nonce, expiresAt: authorization.expiresAt },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }
    throw error;
  }

  return null;
}
