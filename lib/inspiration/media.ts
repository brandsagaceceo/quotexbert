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

export function newInspirationImagePath(ownerId: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(ownerId)) {
    throw new Error("INVALID_IMAGE_OWNER");
  }
  return `${ROOT}/${ownerId}/${nanoid()}.webp`;
}

export async function uploadInspirationImage(
  input: Buffer,
  ownerId: string,
  reservedPath?: string,
): Promise<string> {
  const pathname = reservedPath ?? newInspirationImagePath(ownerId);
  if (!isInspirationImagePath(pathname) || !pathname.startsWith(`${ROOT}/${ownerId}/`)) {
    throw new Error("INVALID_IMAGE_OWNER");
  }
  const image = await normalizeInspirationImage(input);
  await put(pathname, image, {
    access: "private",
    ...getPrivateBlobCredentials(),
    addRandomSuffix: false,
    allowOverwrite: false,
    contentType: "image/webp",
    cacheControlMaxAge: 60,
  });
  return pathname;
}

export async function downloadPortfolioImage(value: string): Promise<Buffer> {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !url.hostname.endsWith(".public.blob.vercel-storage.com")
  ) {
    throw new Error("PORTFOLIO_IMAGE_INVALID");
  }
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (
    !response.ok ||
    !response.headers.get("content-type")?.startsWith("image/") ||
    Number(response.headers.get("content-length") || "0") >
      MAX_INSPIRATION_IMAGE_BYTES ||
    !response.body
  ) {
    throw new Error("PORTFOLIO_IMAGE_INVALID");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      length += chunk.byteLength;
      if (length > MAX_INSPIRATION_IMAGE_BYTES)
        throw new Error("IMAGE_SIZE_INVALID");
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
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
