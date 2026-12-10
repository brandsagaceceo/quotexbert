import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import {
  isSeoScheduledPublishingEnabled,
  publishDueSeoArticle,
} from "@/lib/seo/scheduled-publishing";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const authError = authorizeCron(request);
  if (authError) return authError;
  if (!isSeoScheduledPublishingEnabled())
    return NextResponse.json({
      skipped: "SEO scheduled publishing is disabled.",
    });
  try {
    return NextResponse.json(await publishDueSeoArticle());
  } catch (error) {
    console.error(
      "[SEO_PUBLISH_CRON] Publishing failed",
      error instanceof Error ? error.name : "Error",
    );
    return NextResponse.json(
      { error: "SEO scheduled publishing failed." },
      { status: 500 },
    );
  }
}
