export function isInspirationFeedEnabled(): boolean {
  return (
    process.env.INSPIRATION_FEED_ENABLED === "true" &&
    process.env.INSPIRATION_DATABASE_READY === "true"
  );
}

export function isInspirationGalleryReady(): boolean {
  return isInspirationFeedEnabled() && process.env.INSPIRATION_GALLERY_DATABASE_READY === "true";
}

export function isInspirationImageReconciliationEnabled(): boolean {
  return process.env.INSPIRATION_IMAGE_REGISTRY_DATABASE_READY === "true" &&
    process.env.INSPIRATION_IMAGE_RECONCILIATION_ENABLED === "true" &&
    (process.env.VERCEL_ENV === "production" ||
      (process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" &&
        process.env.INSPIRATION_IMAGE_RECONCILIATION_PREVIEW_ENABLED === "true"));
}

export function canUploadInspirationGallery(): boolean {
  return isInspirationGalleryReady() && isInspirationImageReconciliationEnabled();
}

export function areInspirationCollectionsReady(): boolean {
  return isInspirationFeedEnabled() && process.env.INSPIRATION_COLLECTIONS_DATABASE_READY === "true";
}

export function isInspirationRoute(pathname: string): boolean {
  const isUnder = (root: string) =>
    pathname === root || pathname.startsWith(`${root}/`);
  return (
    isUnder("/feed") ||
    isUnder("/admin/inspiration") ||
    isUnder("/api/inspiration") ||
    isUnder("/api/admin/inspiration") ||
    /^\/api\/blog\/[^/]+\/products\/?$/.test(pathname)
  );
}

export function canWriteInspirationContent(): boolean {
  if (!isInspirationFeedEnabled()) return false;
  if (process.env.VERCEL_ENV === "production") return true;
  return (
    process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" &&
    process.env.INSPIRATION_PREVIEW_WRITES_ENABLED === "true"
  );
}

export function isInspirationScheduledPublishingEnabled(): boolean {
  if (!canWriteInspirationContent() ||
      process.env.INSPIRATION_SCHEDULED_PUBLISHING_ENABLED !== "true") return false;
  return process.env.VERCEL_ENV !== "production" ||
    process.env.INSPIRATION_SCHEDULED_PUBLISHING_LIVE_APPROVED === "true";
}
