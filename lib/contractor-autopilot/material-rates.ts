export type ContractorMaterialRate = {
  id: string;
  label: string;
  unit: string;
  unitPriceCents: number;
};

export type ContractorMaterialRateInput = {
  id?: string;
  label: string;
  unit: string;
  unitPriceCents: number;
};

const MAX_RATES = 50;
const MAX_UNIT_PRICE_CENTS = 1_000_000_000;
const MAX_LINE_TOTAL_CENTS = 1_000_000_000;
const MAX_QUANTITY_MILLI = 10_000_000;

export function parseContractorMaterialRates(
  value: unknown,
):
  | { rates: ContractorMaterialRateInput[] }
  | { error: string } {
  if (!Array.isArray(value) || value.length > MAX_RATES) {
    return { error: `Add no more than ${MAX_RATES} material rates.` };
  }

  const rates: ContractorMaterialRateInput[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { error: "Each material rate must be an object." };
    }
    const record = entry as Record<string, unknown>;
    const label =
      typeof record.label === "string" ? record.label.trim() : "";
    const unit = typeof record.unit === "string" ? record.unit.trim() : "";
    if (
      !label ||
      label.length > 100 ||
      /[\u0000-\u001f\u007f]/.test(label) ||
      !unit ||
      unit.length > 32 ||
      /[\u0000-\u001f\u007f]/.test(unit) ||
      !Number.isSafeInteger(record.unitPriceCents) ||
      (record.unitPriceCents as number) < 0 ||
      (record.unitPriceCents as number) > MAX_UNIT_PRICE_CENTS
    ) {
      return {
        error:
          "Use a material name up to 100 characters, a unit up to 32 characters, and a valid CAD unit price.",
      };
    }
    const id =
      record.id === undefined
        ? undefined
        : typeof record.id === "string" &&
            record.id.length > 0 &&
            record.id.length <= 100
          ? record.id
          : null;
    if (id === null || (id && ids.has(id))) {
      return { error: "A material rate identifier is invalid or duplicated." };
    }
    const nameKey = `${label.toLowerCase()}\u0000${unit.toLowerCase()}`;
    if (names.has(nameKey)) {
      return { error: "Material names and units must be unique." };
    }
    if (id) ids.add(id);
    names.add(nameKey);
    rates.push({
      ...(id ? { id } : {}),
      label,
      unit,
      unitPriceCents: record.unitPriceCents as number,
    });
  }
  return { rates };
}

export function calculateMaterialRateChargeCents(
  unitPriceCents: number,
  quantity: number,
): number | null {
  if (
    !Number.isSafeInteger(unitPriceCents) ||
    unitPriceCents < 0 ||
    unitPriceCents > MAX_UNIT_PRICE_CENTS ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    quantity > 10_000
  ) {
    return null;
  }
  const quantityMilli = Math.round(quantity * 1_000);
  if (
    quantityMilli < 1 ||
    quantityMilli > MAX_QUANTITY_MILLI ||
    Math.abs(quantity * 1_000 - quantityMilli) > 1e-8
  ) {
    return null;
  }
  const numerator = BigInt(unitPriceCents) * BigInt(quantityMilli);
  const roundedCents = Number(
    (numerator + BigInt(500)) / BigInt(1_000),
  );
  return Number.isSafeInteger(roundedCents) &&
    roundedCents <= MAX_LINE_TOTAL_CENTS
    ? roundedCents
    : null;
}
