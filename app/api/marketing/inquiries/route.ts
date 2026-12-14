import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import {
  marketingIntakeEnabled,
  marketingRecordsAvailable,
  parseMarketingInquiry,
} from "@/lib/marketing/inquiries";
import { readMarketingJson } from "@/lib/marketing/request";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store" };
class InquiryLimitError extends Error {}

export async function GET() {
  if (!marketingRecordsAvailable())
    return NextResponse.json(
      { error: "Marketing inquiries are not enabled." },
      { status: 503 },
    );
  const auth = await resolveAuthUser();
  if ("error" in auth)
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const inquiries = await prisma.marketingInquiry.findMany({
      where: { ownerId: auth.user.dbUserId, owner: { isActive: true } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        companyName: true,
        status: true,
        createdAt: true,
        images: {
          select: { id: true, kind: true, reviewStatus: true, createdAt: true },
        },
      },
    });
    return NextResponse.json({ inquiries }, { headers: noStore });
  } catch (error) {
    console.error("[MARKETING] Could not load inquiries", error);
    return NextResponse.json(
      { error: "Unable to load inquiries." },
      { status: 500, headers: noStore },
    );
  }
}

export async function POST(request: Request) {
  if (!marketingIntakeEnabled())
    return NextResponse.json(
      { error: "Marketing inquiries are not enabled." },
      { status: 503 },
    );
  const auth = await resolveAuthUser();
  if ("error" in auth)
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await readMarketingJson(request);
  if (body.error) return body.error;
  const data = parseMarketingInquiry(body.value);
  if (!data)
    return NextResponse.json(
      {
        error:
          "Please provide valid inquiry details and confirm your business is not a competing contractor.",
      },
      { status: 400 },
    );
  try {
    const user = await prisma.user.findUnique({
      where: { id: auth.user.dbUserId },
      select: { isActive: true },
    });
    if (!user?.isActive)
      return NextResponse.json(
        { error: "An active account is required." },
        { status: 403 },
      );
    const ownerId = auth.user.dbUserId;
    const inquiry = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ownerId}))`;
      const recent = await tx.marketingInquiry.count({
        where: { ownerId, createdAt: { gte: new Date(Date.now() - 86400000) } },
      });
      if (recent >= 3) throw new InquiryLimitError();
      return tx.marketingInquiry.create({
        data: { ...data, ownerId },
        select: { id: true, status: true },
      });
    });
    return NextResponse.json({ inquiry }, { status: 201, headers: noStore });
  } catch (error) {
    if (error instanceof InquiryLimitError) {
      return NextResponse.json(
        { error: "Please wait before submitting another inquiry." },
        { status: 429 },
      );
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "This inquiry has already been submitted." },
        { status: 409 },
      );
    }
    console.error("[MARKETING] Could not save inquiry", error);
    return NextResponse.json(
      { error: "Unable to save the inquiry." },
      { status: 500, headers: noStore },
    );
  }
}
