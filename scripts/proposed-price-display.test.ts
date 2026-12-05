import assert from "node:assert/strict";
import { formatProposedPrice } from "../lib/currency";

assert.equal(formatProposedPrice(null), "Price not provided");
assert.equal(formatProposedPrice(""), "Price not provided");
assert.equal(formatProposedPrice("not a price"), "Price not provided");
assert.equal(formatProposedPrice("1500"), `$${(1500).toLocaleString()}`);
assert.equal(formatProposedPrice("0"), "$0");
console.log("proposed-price-display tests passed");
