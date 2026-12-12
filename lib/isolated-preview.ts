export function isIsolatedPreview(): boolean {
  return (
    process.env.VERCEL_ENV === "preview" &&
    process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true"
  );
}
