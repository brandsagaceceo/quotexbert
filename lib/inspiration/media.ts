import { del, get, put } from "@vercel/blob";
import { nanoid } from "nanoid";
import { getPrivateBlobCredentials } from "@/lib/upload";
import { MAX_INSPIRATION_IMAGE_BYTES } from "@/lib/inspiration/image-validation";
import { optimizeDisplayPhoto } from "@/lib/image-optimization";

const ROOT = "inspiration-submissions";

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
  variant: "full" | "feed" | "feed-small" = "full",
): Promise<Buffer> {
  return optimizeDisplayPhoto(input, {
    maxBytes: MAX_INSPIRATION_IMAGE_BYTES,
    width: variant === "feed-small" ? 640 : variant === "feed" ? 960 : 1600,
    height: variant === "feed-small" ? 800 : variant === "feed" ? 1200 : 2200,
  });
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
