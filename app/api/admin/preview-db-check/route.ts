import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PREVIEW_BRANCH = "feat/inspiration-feed-product-blog";
const ISOLATED_NEON_ENDPOINT_ID = "ep-polished-sky-bc3sq2xz";
const ISOLATED_DATABASE_NAME = "neondb";
const ADMIN_EMAILS = (
  process.env.ADMIN_EMAILS || "brandsagaceo@gmail.com,quotexbert@gmail.com"
)
  .split(",")
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);

function respond(result: Record<string, unknown>, status = 200) {
  return NextResponse.json(result, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET() {
  if (
    process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !== PREVIEW_BRANCH
  ) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const { userId } = await auth();
    if (!userId) return respond({ error: "Unauthorized" }, 401);

    const client = await clerkClient();
    const user = await client.users.getUser(userId);
    const primaryEmail = user.emailAddresses.find(
      (email) => email.id === user.primaryEmailAddressId,
    );
    if (
      !primaryEmail ||
      !ADMIN_EMAILS.includes(primaryEmail.emailAddress.trim().toLowerCase())
    ) {
      return respond({ error: "Forbidden" }, 403);
    }

    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      return respond({
        adminAuthorized: true,
        databaseTarget: "UNVERIFIABLE",
        connection: "NOT_RUN",
      });
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(databaseUrl);
    } catch {
      return respond({
        adminAuthorized: true,
        databaseTarget: "UNVERIFIABLE",
        connection: "NOT_RUN",
      });
    }

    const hostname = parsedUrl.hostname.toLowerCase();
    const endpointId = (hostname.split(".")[0] ?? "").replace(/-pooler$/, "");
    const endpointMatches =
      hostname.endsWith(".neon.tech") &&
      endpointId === ISOLATED_NEON_ENDPOINT_ID;
    const databaseNameMatches =
      decodeURIComponent(parsedUrl.pathname.replace(/^\/+/, "")) ===
      ISOLATED_DATABASE_NAME;

    if (!endpointMatches || !databaseNameMatches) {
      return respond({
        adminAuthorized: true,
        databaseTarget: "MISMATCH",
        endpointMatches,
        databaseNameMatches,
        connection: "NOT_RUN",
      });
    }

    const { PrismaClient } = await import("@prisma/client");
    const prisma = new PrismaClient();
    let connection: "PASS" | "FAIL" = "FAIL";
    try {
      await prisma.$queryRaw`SELECT 1`;
      connection = "PASS";
    } catch {
      connection = "FAIL";
    } finally {
      await prisma.$disconnect();
    }

    return respond({
      adminAuthorized: true,
      databaseTarget: "MATCH",
      endpointMatches: true,
      databaseNameMatches: true,
      connection,
    });
  } catch {
    return respond({
      databaseTarget: "UNVERIFIABLE",
      connection: "NOT_RUN",
    }, 503);
  }
}
