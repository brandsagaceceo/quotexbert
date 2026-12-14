import { NextResponse } from "next/server";
import { areInspirationCollectionsReady, isInspirationGalleryReady } from "@/lib/inspiration/feature-flags";

export const dynamic = "force-dynamic";
export function GET() {
  return NextResponse.json({ gallery: isInspirationGalleryReady(), collections: areInspirationCollectionsReady() }, { headers: { "Cache-Control": "private, no-store" } });
}
