const PRIVATE_PHOTO_ROOT = "homeowner-photos";
const PRIVATE_PHOTO_ROUTE = "/api/private-photo";

export function isPrivatePhotoPathname(pathname: string): boolean {
  const parts = pathname.split("/");
  return (
    parts.length === 3 &&
    parts[0] === PRIVATE_PHOTO_ROOT &&
    /^[A-Za-z0-9_-]+$/.test(parts[1] || "") &&
    /^[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/.test(parts[2] || "")
  );
}

export function privatePhotoUrl(pathname: string): string {
  if (!isPrivatePhotoPathname(pathname)) {
    throw new Error("INVALID_PRIVATE_PHOTO_PATH");
  }
  return `${PRIVATE_PHOTO_ROUTE}?pathname=${encodeURIComponent(pathname)}`;
}

export function privatePhotoPath(photoUrl: string): string | null {
  try {
    const url = new URL(photoUrl, "https://local.invalid");
    if (
      url.origin !== "https://local.invalid" ||
      url.pathname !== PRIVATE_PHOTO_ROUTE
    ) {
      return null;
    }

    const pathname = url.searchParams.get("pathname");
    return pathname && isPrivatePhotoPathname(pathname) ? pathname : null;
  } catch {
    return null;
  }
}

export function isPrivatePhotoOwnedBy(photoUrl: string, userId: string): boolean {
  const pathname = privatePhotoPath(photoUrl);
  return Boolean(pathname?.startsWith(`${PRIVATE_PHOTO_ROOT}/${userId}/`));
}

export function privatePhotoThumbnailUrl(photoUrl: string): string {
  const pathname = privatePhotoPath(photoUrl);
  if (!pathname) return photoUrl;
  return `${privatePhotoUrl(pathname)}&variant=thumbnail`;
}

export function privatePhotoResponsiveSourceSet(photoUrl: string): string | undefined {
  const pathname = privatePhotoPath(photoUrl);
  if (!pathname) return undefined;
  const url = privatePhotoUrl(pathname);
  return `${url}&variant=thumbnail 480w, ${url}&variant=medium 960w`;
}
