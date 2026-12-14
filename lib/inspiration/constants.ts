export const INSPIRATION_CATEGORIES = [
  { id: "kitchen-renovation", label: "Kitchens" },
  { id: "bathroom-renovation", label: "Bathrooms" },
  { id: "basement-renovation", label: "Basements" },
  { id: "living-room", label: "Living rooms" },
  { id: "bedroom", label: "Bedrooms" },
  { id: "flooring-installation-repair", label: "Flooring" },
  { id: "painting-interior-exterior", label: "Painting" },
  { id: "decks-fences", label: "Decks" },
  { id: "landscaping", label: "Landscaping" },
  { id: "diy", label: "DIY" },
  { id: "before-after", label: "Before and after" },
  { id: "ai-design-ideas", label: "AI design ideas" },
  { id: "featured-products", label: "Featured products" },
] as const;

export type InspirationCategory = (typeof INSPIRATION_CATEGORIES)[number]["id"];

export const INSPIRATION_CONTENT_TYPES = [
  "homeowner",
  "diy",
  "contractor",
  "before_after",
  "ai_concept",
  "tip",
  "featured_product",
  "sponsored",
] as const;

export const AMAZON_ASSOCIATE_DISCLOSURE =
  "As an Amazon Associate I earn from qualifying purchases.";
