import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import {
  createCuratedInspirationDraft,
  isCuratedInspirationDraftingEnabled,
} from "@/lib/inspiration/curated-drafts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const authError = authorizeCron(request);
  if (authError) return authError;
  if (!isCuratedInspirationDraftingEnabled()) {
    return NextResponse.json({
      skipped: "Curated inspiration drafting is disabled.",
    });
  }
  try {
    return NextResponse.json(await createCuratedInspirationDraft());
  } catch (error) {
    console.error(
      "[INSPIRATION_DRAFT_CRON] Draft creation failed",
      error instanceof Error ? error.name : "Error",
    );
    return NextResponse.json(
      { error: "Curated inspiration drafting failed." },
      { status: 500 },
    );
  }
}
