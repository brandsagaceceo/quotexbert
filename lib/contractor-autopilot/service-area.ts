import { isContractorAutoPilotDatabaseReady } from "@/lib/contractor-autopilot/flags";

export function areAutoPilotServiceAreasEnabled(): boolean {
  if (!isContractorAutoPilotDatabaseReady() ||
      process.env.CONTRACTOR_AUTOPILOT_SERVICE_AREAS_ENABLED !== "true" ||
      process.env.CONTRACTOR_AUTOPILOT_SERVICE_AREAS_DATABASE_READY !== "true") return false;
  return process.env.VERCEL_ENV === "production" ||
    (process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true" && process.env.CONTRACTOR_AUTOPILOT_SERVICE_AREAS_PREVIEW_ENABLED === "true");
}

const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-CA");

export function parseAutoPilotServiceCities(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 30) return null;
  const cities: string[] = [];
  const keys = new Set<string>();
  for (const city of value) {
    if (typeof city !== "string" || !city.trim() || city.trim().length > 100 || /[\r\n,]/.test(city)) return null;
    const formatted = city.trim().replace(/\s+/g, " ");
    const key = normalize(formatted);
    if (keys.has(key)) return null;
    keys.add(key);
    cities.push(formatted);
  }
  return cities;
}

export function isAutoPilotServiceCityEligible(cities: unknown, city: string | null, province: string | null): boolean {
  const parsed = parseAutoPilotServiceCities(cities);
  if (!parsed || !city || !province || !["on", "ontario"].includes(normalize(province))) return false;
  return parsed.some((item) => normalize(item) === normalize(city));
}
