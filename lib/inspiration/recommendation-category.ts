import type { InspirationCategory } from "@/lib/inspiration/constants";

const CATEGORY_PATTERNS: { pattern: RegExp; category: InspirationCategory }[] =
  [
    { pattern: /\bkitchens?\b/i, category: "kitchen-renovation" },
    { pattern: /\bbathrooms?\b/i, category: "bathroom-renovation" },
    { pattern: /\bbasements?\b/i, category: "basement-renovation" },
    { pattern: /\bliving[ -]rooms?\b/i, category: "living-room" },
    { pattern: /\bbedrooms?\b/i, category: "bedroom" },
    {
      pattern: /\b(?:floors?|flooring)\b/i,
      category: "flooring-installation-repair",
    },
    { pattern: /\bpaint(?:ing)?\b/i, category: "painting-interior-exterior" },
    { pattern: /\b(?:decks?|fences?)\b/i, category: "decks-fences" },
    { pattern: /\blandscap(?:es?|ing)\b/i, category: "landscaping" },
  ];

export function getRecommendationCategory(
  description: string,
): InspirationCategory | null {
  return (
    CATEGORY_PATTERNS.find(({ pattern }) => pattern.test(description))
      ?.category ?? null
  );
}
