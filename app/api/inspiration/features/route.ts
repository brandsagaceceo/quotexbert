import { NextResponse } from "next/server";
import { areInspirationCollectionsReady, canUploadInspirationGallery } from "@/lib/inspiration/feature-flags";

export const dynamic = "force-dynamic";
export function GET() {
  return NextResponse.json({ gallery: canUploadInspirationGallery(), collections: areInspirationCollectionsReady() }, { headers: { "Cache-Control": "private, no-store" } });
}
