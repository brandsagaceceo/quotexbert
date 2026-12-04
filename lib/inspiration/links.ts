export function getInspirationPostImageHref(post: {
  contentType: string;
  relatedBlogSlug: string | null;
  slug: string;
}): string {
  if (post.contentType === "featured_product" && post.relatedBlogSlug) {
    return `/blog/${encodeURIComponent(post.relatedBlogSlug)}`;
  }

  return `/feed/${encodeURIComponent(post.slug)}`;
}
