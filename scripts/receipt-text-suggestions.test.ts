import assert from "node:assert/strict";
import { extractReceiptTextSuggestions } from "../lib/contractor-finances/receipt-text";

assert.deepEqual(extractReceiptTextSuggestions("Merchant: Hardware Store\nDate: 2026-03-01\nSubtotal $100.00\nHST $13.00\nTotal $113.00"), {
  merchant: "Hardware Store", occurredOn: "2026-03-01", subtotal: "100.00", tax: "13.00", total: "113.00",
});
assert.deepEqual(extractReceiptTextSuggestions("Store: Shop\nDate: 2026-02-30\nSubtotal 9.00\nGST 0.45\nPST 0.63\nTotal 10.08\nTotal 11.00"), {
  merchant: "Shop", occurredOn: null, subtotal: "9.00", tax: null, total: null,
});
assert.deepEqual(extractReceiptTextSuggestions("Some Store\n03/04/2026\nDiscount 10.00\nTotal 0.00"), {
  merchant: null, occurredOn: null, subtotal: null, tax: null, total: null,
});
console.log("Receipt text suggestion validation checks passed");
