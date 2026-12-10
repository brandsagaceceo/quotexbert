import { NextRequest, NextResponse } from "next/server";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";
import {
  buildSeoImageMarkdown,
  isValidSeoImageMetadata,
  uploadSeoContentImage,
} from "@/lib/seo/content-images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const admin = await resolveSeoAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const form = await request.formData();
    const file = form.get("file");
    const alt = text(form, "alt", 220);
    const credit = text(form, "credit", 220);
    if (
      !(file instanceof File) ||
      !["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(
        file.type,
      ) ||
      !file.size ||
      file.size > 10 * 1024 * 1024 ||
      !isValidSeoImageMetadata(alt, credit)
    ) {
      return NextResponse.json(
        {
          error:
            "Choose a JPEG, PNG or WebP image up to 10 MB and provide alt text and a public image credit.",
        },
        { status: 400 },
      );
    }

    const url = await uploadSeoContentImage(
      Buffer.from(await file.arrayBuffer()),
      admin.id,
      file.type,
    );
    return NextResponse.json({
      url,
      markdown: buildSeoImageMarkdown(url, alt, credit),
    });
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_SEO_IMAGE_METADATA")
      return NextResponse.json(
        { error: "Image alt text or credit contains unsupported characters." },
        { status: 400 },
      );
    console.error(
      "[SEO_IMAGE] Failed to upload editorial image",
      error instanceof Error ? error.name : "Error",
    );
    return NextResponse.json(
      { error: "Unable to upload the editorial image." },
      { status: 500 },
    );
  }
}

function text(form: FormData, key: string, maxLength: number): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}
