import assert from "node:assert/strict";
import {
  calculateMaterialRateChargeCents,
  parseContractorMaterialRates,
} from "../lib/contractor-autopilot/material-rates";

assert.deepEqual(
  parseContractorMaterialRates([
    {
      id: "rate-1",
      label: "  Tile  ",
      unit: " box ",
      unitPriceCents: 2_500,
    },
  ]),
  {
    rates: [
      {
        id: "rate-1",
        label: "Tile",
        unit: "box",
        unitPriceCents: 2_500,
      },
    ],
  },
  "valid contractor rates are normalized",
);
assert.ok(
  "error" in
    parseContractorMaterialRates([
      { label: "Tile", unit: "box", unitPriceCents: 2_500 },
      { label: " tile ", unit: "BOX", unitPriceCents: 3_000 },
    ]),
  "duplicate material names and units are rejected case-insensitively",
);
assert.ok(
  "error" in
    parseContractorMaterialRates([
      { label: "Tile", unit: "box", unitPriceCents: -1 },
    ]),
  "negative prices are rejected",
);
assert.equal(
  calculateMaterialRateChargeCents(2_500, 2.5),
  6_250,
  "fractional quantities are charged in integer cents",
);
assert.equal(
  calculateMaterialRateChargeCents(1, 0.5),
  1,
  "half-cent line amounts round to the nearest cent",
);
assert.equal(
  calculateMaterialRateChargeCents(2_500, 0.0001),
  null,
  "quantities finer than three decimal places are rejected",
);
assert.equal(
  calculateMaterialRateChargeCents(1_000_000_000, 2),
  null,
  "line totals above the configured monetary bound are rejected",
);

console.log("Contractor material pricing policy tests passed");
