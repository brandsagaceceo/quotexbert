export function isInspirationFeedEnabled(): boolean {
  return process.env.INSPIRATION_FEED_ENABLED === "true";
}

export function canWriteInspirationContent(): boolean {
  if (!isInspirationFeedEnabled()) return false;
  if (process.env.VERCEL_ENV === "production") return true;
  return (
    process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" &&
    process.env.INSPIRATION_PREVIEW_WRITES_ENABLED === "true"
  );
}
