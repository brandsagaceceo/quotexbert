export function isApprovedSeoImageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      url.hostname.endsWith(".public.blob.vercel-storage.com") &&
      url.pathname.startsWith("/seo-content/") &&
      !/[()\s]/.test(value)
    );
  } catch {
    return false;
  }
}
