import type { InspirationCategory } from "@/lib/inspiration/constants";

const CATEGORY_PATTERNS: { pattern: RegExp; category: InspirationCategory }[] =
  [
    { pattern: /\bkitchen\b/i, category: "kitchen-renovation" },
    { pattern: /\bbathroom\b/i, category: "bathroom-renovation" },
    { pattern: /\bbasement\b/i, category: "basement-renovation" },
    { pattern: /\bliving room\b/i, category: "living-room" },
    { pattern: /\bbedroom\b/i, category: "bedroom" },
    {
      pattern: /\b(?:floor|flooring)\b/i,
      category: "flooring-installation-repair",
    },
    { pattern: /\bpaint(?:ing)?\b/i, category: "painting-interior-exterior" },
    { pattern: /\b(?:deck|fence)\b/i, category: "decks-fences" },
    { pattern: /\blandscap(?:e|ing)\b/i, category: "landscaping" },
  ];

export function getRecommendationCategory(
  description: string,
): InspirationCategory | null {
  return (
    CATEGORY_PATTERNS.find(({ pattern }) => pattern.test(description))
      ?.category ?? null
  );
}
