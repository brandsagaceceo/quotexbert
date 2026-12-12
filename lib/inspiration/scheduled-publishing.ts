import { isSafeInspirationText } from "@/lib/inspiration/safety";

export function isEligibleScheduledPost(post: {
  title: string;
  caption: string;
  imageAlt: string;
  author: { role: string | null };
  clientPermissionAt: Date | null;
}): boolean {
  return (
    isSafeInspirationText(post.title) &&
    isSafeInspirationText(post.caption) &&
    isSafeInspirationText(post.imageAlt) &&
    (post.author.role !== "contractor" || post.clientPermissionAt !== null)
  );
}
