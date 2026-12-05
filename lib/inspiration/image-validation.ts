export const MAX_INSPIRATION_IMAGE_BYTES = 4 * 1024 * 1024;

export const INSPIRATION_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type InspirationImageValidationIssue =
  | "unsupported_type"
  | "empty"
  | "too_large";

export const INSPIRATION_IMAGE_VALIDATION_MESSAGES: Record<
  InspirationImageValidationIssue,
  string
> = {
  unsupported_type: "Choose a JPEG, PNG, or WebP image.",
  empty: "This image file is empty. Choose another image.",
  too_large: "Images must be 4 MB or smaller. Choose a smaller image.",
};

export function getInspirationImageValidationIssue(file: {
  type: string;
  size: number;
}): InspirationImageValidationIssue | null {
  if (!INSPIRATION_IMAGE_MIME_TYPES.some((type) => type === file.type)) {
    return "unsupported_type";
  }
  if (file.size === 0) return "empty";
  if (file.size > MAX_INSPIRATION_IMAGE_BYTES) return "too_large";
  return null;
}
