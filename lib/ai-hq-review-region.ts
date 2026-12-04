const DURHAM_CITIES = new Set([
  "ajax",
  "beaverton",
  "brooklin",
  "brock",
  "cannington",
  "clarington",
  "courtice",
  "newcastle",
  "oshawa",
  "pickering",
  "port perry",
  "scugog",
  "sunderland",
  "uxbridge",
  "whitby",
]);

const GTA_CITIES = new Set([
  "aurora",
  "brampton",
  "burlington",
  "caledon",
  "concord",
  "etobicoke",
  "georgetown",
  "halton hills",
  "king",
  "markham",
  "milton",
  "mississauga",
  "newmarket",
  "north york",
  "oakville",
  "richmond hill",
  "scarborough",
  "stouffville",
  "toronto",
  "vaughan",
  "whitchurch-stouffville",
  "woodbridge",
]);

export type AiHqReviewRegion = "Durham Region" | "Greater Toronto Area";

export function getAiHqReviewRegion(
  city: unknown,
  province: unknown,
): AiHqReviewRegion | null {
  if (
    typeof city !== "string" ||
    typeof province !== "string" ||
    !["on", "ontario"].includes(province.trim().toLowerCase())
  ) {
    return null;
  }

  const normalizedCity = city.trim().toLowerCase().replace(/\s+/g, " ");
  if (DURHAM_CITIES.has(normalizedCity)) return "Durham Region";
  if (GTA_CITIES.has(normalizedCity)) return "Greater Toronto Area";
  return null;
}
