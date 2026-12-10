import { nanoid } from "nanoid";
import { optimizeDisplayPhoto } from "@/lib/image-optimization";
import { uploadImage } from "@/lib/upload";
import { isApprovedSeoImageUrl } from "@/lib/seo/content-image-url";

const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const SAFE_TEXT = /^[^<>\r\n]{3,220}$/;

export function buildSeoImageMarkdown(
  url: string,
  alt: string,
  credit: string,
): string {
  const cleanAlt = alt.trim();
  const cleanCredit = credit.trim();
  if (
    !isApprovedSeoImageUrl(url) ||
    !SAFE_TEXT.test(cleanAlt) ||
    !SAFE_TEXT.test(cleanCredit) ||
    cleanAlt.includes("]") ||
    cleanCredit.includes("*")
  ) {
    throw new Error("INVALID_SEO_IMAGE_METADATA");
  }
  return `![${cleanAlt}](${url})\n\n*Image credit: ${cleanCredit}*`;
}

export async function uploadSeoContentImage(
  input: Buffer,
  adminId: string,
  declaredType: string,
  uploader: typeof uploadImage = uploadImage,
): Promise<string> {
  if (!/^[A-Za-z0-9_-]+$/.test(adminId)) {
    throw new Error("INVALID_IMAGE_OWNER");
  }
  const image = await optimizeDisplayPhoto(input, {
    maxBytes: MAX_SOURCE_BYTES,
    width: 1920,
    height: 1920,
    declaredType,
  });
  return uploader(
    image,
    `seo-content/${adminId}/${nanoid()}.webp`,
    "image/webp",
  );
}
