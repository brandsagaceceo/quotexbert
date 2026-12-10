const ARTICLE_IMAGE_SIZES = "(max-width: 896px) calc(100vw - 96px), 800px";

export function unsplashSourceSet(source: string): string | null {
  let url: URL;
  try {
    url = new URL(source.replace(/&amp;/g, "&"));
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== "images.unsplash.com" ||
    url.port ||
    url.username ||
    url.password ||
    !/^\/photo-[a-zA-Z0-9-]+$/.test(url.pathname)
  ) return null;
  const width = Number(url.searchParams.get("w"));
  const height = Number(url.searchParams.get("h"));
  if (
    !Number.isInteger(width) ||
    width < 1 ||
    width > 5000 ||
    !Number.isInteger(height) ||
    height < 1 ||
    height > 5000
  ) return null;
  const widths = [...new Set([480, 960, width].filter((value) => value <= width))];
  return widths.map((value) => {
    const variant = new URL(url);
    variant.searchParams.set("w", String(value));
    variant.searchParams.set("h", String(Math.max(1, Math.round(height * value / width))));
    return `${variant.toString()} ${value}w`;
  }).join(", ");
}

export function optimizeStaticBlogImages(html: string): string {
  return html.replace(
    /<img\s+src="(https:\/\/images\.unsplash\.com\/[^"]+)"([^>]*?)\/?>/g,
    (tag, src: string, attributes: string) => {
      if (/\b(?:srcset|sizes|loading|decoding)\s*=/i.test(attributes)) return tag;
      const sourceSet = unsplashSourceSet(src);
      if (!sourceSet) return tag;
      return `<img src="${src}"${attributes.replace(/\/\s*$/, "")} srcset="${sourceSet.replace(/&/g, "&amp;")}" sizes="${ARTICLE_IMAGE_SIZES}" loading="lazy" decoding="async" />`;
    },
  );
}
