import { isSafeInspirationText } from "@/lib/inspiration/safety";

export function isEligibleScheduledPost(post: {
  title: string;
  caption: string;
  author: { role: string | null };
  clientPermissionAt: Date | null;
}): boolean {
  return (
    isSafeInspirationText(post.title) &&
    isSafeInspirationText(post.caption) &&
    (post.author.role !== "contractor" || post.clientPermissionAt !== null)
  );
}
