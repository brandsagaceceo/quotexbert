export const MARKETING_BUSINESS_CATEGORIES = [
  "manufacturer",
  "supplier",
  "retailer",
  "equipment_rental",
  "workwear",
  "other_non_competing",
] as const;
export const MARKETING_PLACEMENTS = [
  "job_board",
  "inspiration_feed",
  "product_guide",
  "homepage",
] as const;
export const MARKETING_AUDIENCES = [
  "contractors",
  "homeowners",
  "both",
] as const;
export const MARKETING_STATUSES = [
  "submitted",
  "reviewing",
  "contacted",
  "declined",
  "closed",
] as const;

export function marketingRecordsAvailable(): boolean {
  return (
    process.env.MARKETING_DATABASE_READY === "true" &&
    (process.env.VERCEL_ENV === "production" ||
      process.env.QUOTEXBERT_PREVIEW_ISOLATED === "true")
  );
}

export function marketingIntakeEnabled(): boolean {
  return (
    marketingRecordsAvailable() &&
    process.env.MARKETING_INTAKE_ENABLED === "true" &&
    (process.env.VERCEL_ENV !== "production" ||
      process.env.MARKETING_INTAKE_LIVE_APPROVED === "true")
  );
}

export function marketingImageUploadsEnabled(): boolean {
  return (
    marketingIntakeEnabled() &&
    process.env.MARKETING_IMAGE_UPLOADS_ENABLED === "true"
  );
}

function inList<T extends string>(
  value: unknown,
  values: readonly T[],
): value is T {
  return typeof value === "string" && values.some((item) => item === value);
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result.length > 0 && result.length <= max ? result : null;
}

export function parseMarketingInquiry(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const requestKey = text(data.requestKey, 36);
  const companyName = text(data.companyName, 120);
  const contactName = text(data.contactName, 120);
  const contactEmail = text(data.contactEmail, 254);
  const serviceArea = text(data.serviceArea, 160);
  const budget = text(data.budget, 120);
  const details = text(data.details, 2000);
  const category = data.businessCategory;
  const audience = data.audience;
  const placements = data.placements;
  if (
    !requestKey ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
      requestKey,
    ) ||
    !companyName ||
    !contactName ||
    !contactEmail ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(contactEmail) ||
    !serviceArea ||
    !budget ||
    !details ||
    !inList(category, MARKETING_BUSINESS_CATEGORIES) ||
    !inList(audience, MARKETING_AUDIENCES) ||
    !Array.isArray(placements) ||
    placements.length === 0 ||
    placements.length > MARKETING_PLACEMENTS.length ||
    !placements.every((item) => inList(item, MARKETING_PLACEMENTS)) ||
    new Set(placements).size !== placements.length ||
    data.nonCompetingConfirmed !== true
  )
    return null;
  return {
    requestKey,
    companyName,
    contactName,
    contactEmail,
    businessCategory: category,
    serviceArea,
    audience,
    placements: JSON.stringify(placements),
    budget,
    details,
  };
}

export function parseMarketingReview(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const status = data.status;
  const note = text(data.note, 2000);
  const proposedPackage =
    data.proposedPackage === "" ? null : text(data.proposedPackage, 2000);
  const date = data.followUpAt === "" ? null : text(data.followUpAt, 10);
  if (
    !inList(status, MARKETING_STATUSES) ||
    !note ||
    (data.proposedPackage !== "" && !proposedPackage) ||
    (data.followUpAt !== "" && (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)))
  )
    return null;
  const followUpAt = date ? new Date(`${date}T12:00:00.000Z`) : null;
  if (
    followUpAt &&
    (Number.isNaN(followUpAt.getTime()) ||
      followUpAt.toISOString().slice(0, 10) !== date)
  )
    return null;
  return { status, note, proposedPackage, followUpAt };
}
