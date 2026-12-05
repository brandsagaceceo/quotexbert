import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const authResult = await resolveAuthUser();
  if ("error" in authResult)
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status },
    );
  try {
    const user = await prisma.user.findUnique({
      where: { id: authResult.user.dbUserId },
      select: {
        role: true,
        isActive: true,
        contractorProfile: { select: { id: true, isActive: true } },
      },
    });
    if (
      !user?.isActive ||
      user.role !== "contractor" ||
      !user.contractorProfile?.isActive
    ) {
      return NextResponse.json({ items: [] });
    }
    const items = await prisma.portfolioItem.findMany({
      where: {
        contractorId: user.contractorProfile.id,
        isPublic: true,
        inspirationPosts: { none: {} },
        OR: [{ imageUrl: { not: null } }, { afterImages: { not: "[]" } }],
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: { id: true, title: true, projectType: true },
    });
    return NextResponse.json({ items });
  } catch (error) {
    console.error(
      "[INSPIRATION_PORTFOLIO] Failed to list public images",
      safeErrorType(error),
    );
    return NextResponse.json(
      { error: "Unable to load public portfolio images." },
      { status: 500 },
    );
  }
}

function safeErrorType(error: unknown): string {
  return error instanceof Error &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
    ? error.name
    : "Error";
}
