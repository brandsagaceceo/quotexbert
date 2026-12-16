export const FEED_EXIT_PATH_STORAGE_KEY = "qx-inspiration-feed-exit-path";

export function isInspirationFeedPath(pathname: string) {
  return pathname === "/feed" || pathname.startsWith("/feed/");
}

export function getInspirationFeedExitPath(candidate: string | null) {
  if (!candidate) return "/";

  try {
    const url = new URL(candidate, "https://quotexbert.invalid");
    if (
      url.origin !== "https://quotexbert.invalid" ||
      isInspirationFeedPath(url.pathname)
    )
      return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}
