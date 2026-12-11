import assert from "node:assert/strict";
import { updateQuoteComparison } from "../lib/quote-comparison";

const quotes = [
  { id: "a", job: { id: "one" } },
  { id: "b", job: { id: "one" } },
  { id: "c", job: { id: "one" } },
  { id: "d", job: { id: "one" } },
  { id: "other", job: { id: "two" } },
];
let selection = updateQuoteComparison([], quotes[0]!, quotes);
assert.deepEqual(selection, { ids: ["a"], error: null });
selection = updateQuoteComparison(selection.ids, quotes[1]!, quotes);
assert.deepEqual(selection.ids, ["a", "b"]);
assert.match(updateQuoteComparison(selection.ids, quotes[4]!, quotes).error ?? "", /same project/);
selection = updateQuoteComparison(selection.ids, quotes[2]!, quotes);
assert.match(updateQuoteComparison(selection.ids, quotes[3]!, quotes).error ?? "", /up to three/);
assert.deepEqual(updateQuoteComparison(selection.ids, quotes[1]!, quotes).ids, ["a", "c"]);
assert.deepEqual(updateQuoteComparison(["missing"], quotes[0]!, quotes).ids, ["a"]);
assert.match(updateQuoteComparison([], { id: "missing", job: { id: "one" } }, quotes).error ?? "", /no longer available/);
console.log("Quote comparisons are limited to available quotes for one project");
