import { del, get, put } from "@vercel/blob";
import { nanoid } from "nanoid";
import sharp from "sharp";
import { getPrivateBlobCredentials } from "@/lib/upload";
import { MAX_INSPIRATION_IMAGE_BYTES } from "@/lib/inspiration/image-validation";

const ROOT = "inspiration-submissions";
const MAX_PIXELS = 40_000_000;

export { MAX_INSPIRATION_IMAGE_BYTES } from "@/lib/inspiration/image-validation";

export function isInspirationImagePath(pathname: string): boolean {
  const parts = pathname.split("/");
  return (
    parts.length === 3 &&
    parts[0] === ROOT &&
    /^[A-Za-z0-9_-]+$/.test(parts[1] || "") &&
    /^[A-Za-z0-9_-]+\.webp$/.test(parts[2] || "")
  );
}

export async function normalizeInspirationImage(
  input: Buffer,
): Promise<Buffer> {
  if (input.length === 0 || input.length > MAX_INSPIRATION_IMAGE_BYTES) {
    throw new Error("IMAGE_SIZE_INVALID");
  }

  const image = sharp(input, {
    failOn: "error",
    limitInputPixels: MAX_PIXELS,
  });
  const metadata = await image.metadata();
  if (
    !metadata.width ||
    !metadata.height ||
    metadata.width * metadata.height > MAX_PIXELS ||
    !["jpeg", "png", "webp"].includes(metadata.format || "")
  ) {
    throw new Error("IMAGE_FORMAT_INVALID");
  }

  return image
    .rotate()
    .resize({
      width: 1600,
      height: 2200,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 82, effort: 4 })
    .toBuffer();
}

export async function uploadInspirationImage(
  input: Buffer,
  ownerId: string,
): Promise<string> {
  if (!/^[A-Za-z0-9_-]+$/.test(ownerId)) {
    throw new Error("INVALID_IMAGE_OWNER");
  }

  const image = await normalizeInspirationImage(input);
  const pathname = `${ROOT}/${ownerId}/${nanoid()}.webp`;
  await put(pathname, image, {
    access: "private",
    ...getPrivateBlobCredentials(),
    contentType: "image/webp",
    cacheControlMaxAge: 60,
  });
  return pathname;
}

export async function getInspirationImage(pathname: string) {
  if (!isInspirationImagePath(pathname)) {
    throw new Error("INVALID_INSPIRATION_IMAGE_PATH");
  }
  return get(pathname, {
    access: "private",
    ...getPrivateBlobCredentials(),
    useCache: false,
  });
}

export async function deleteInspirationImage(pathname: string): Promise<void> {
  if (!isInspirationImagePath(pathname)) {
    throw new Error("INVALID_INSPIRATION_IMAGE_PATH");
  }
  await del(pathname, { ...getPrivateBlobCredentials() });
}
