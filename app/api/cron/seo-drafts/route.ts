import { NextRequest, NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import {
  generateNextSeoDraft,
  isSeoDraftAutomationEnabled,
} from "@/lib/seo/article-generation";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const authError = authorizeCron(request);
  if (authError) return authError;
  const shouldDraft = isSeoDraftAutomationEnabled();
  if (!shouldDraft) {
    return NextResponse.json({
      skipped:
        "SEO draft automation is disabled or its dedicated key, spending approval, and budget configuration are incomplete.",
    });
  }

  try {
    const drafting = await generateNextSeoDraft();
    return NextResponse.json({ publishedCount: 0, drafting });
  } catch (error) {
    const errorType =
      error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
        ? error.name
        : "Error";
    console.error("[SEO_CRON] Draft generation workflow failed", errorType);
    return NextResponse.json(
      { error: "Draft generation failed" },
      { status: 500 },
    );
  }
}
