import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  generateDailyInspirationBundle,
  isDailyBundleEnabled,
} from "@/lib/inspiration/daily-bundle";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (
    !isAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isDailyBundleEnabled()) {
    return NextResponse.json({
      skipped: "Daily inspiration bundle generation is disabled.",
    });
  }

  try {
    const result = await generateDailyInspirationBundle();
    return NextResponse.json({ result });
  } catch (error) {
    const errorType =
      error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
        ? error.name
        : "Error";
    console.error(
      "[INSPIRATION_DAILY_CRON] Bundle generation failed",
      errorType,
    );
    return NextResponse.json(
      { error: "Daily bundle generation failed." },
      { status: 500 },
    );
  }
}

function isAuthorized(
  authorization: string | null,
  secret: string | undefined,
) {
  if (!secret || !authorization?.startsWith("Bearer ")) return false;
  const expected = Buffer.from(secret);
  const supplied = Buffer.from(authorization.slice("Bearer ".length));
  return (
    expected.length === supplied.length && timingSafeEqual(expected, supplied)
  );
}
