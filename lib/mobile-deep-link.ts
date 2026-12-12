const MOBILE_PATHS = new Set([
  "/", "/feed", "/create-lead", "/visualizer", "/contractors", "/messages",
  "/notifications", "/profile", "/quotes", "/contractor/dashboard",
  "/contractor/jobs", "/contractor/customers", "/contractor/appointments",
  "/contractor/quotes", "/contractor/settings", "/homeowner/estimates",
  "/homeowner/jobs", "/homeowner/quotes", "/homeowner/saved-projects",
]);

export function mobileDeepLinkPath(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "www.quotexbert.com" ||
        url.port || url.username || url.password || url.search || url.hash ||
        !MOBILE_PATHS.has(url.pathname)) return null;
    return url.pathname;
  } catch {
    return null;
  }
}
