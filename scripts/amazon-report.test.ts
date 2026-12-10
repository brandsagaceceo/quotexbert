import assert from "node:assert/strict";
import { compareReportCents, formatReportCents, parseAmazonReport, summarizeAmazonReport } from "../lib/inspiration/amazon-report";

const rows = parseAmazonReport('\uFEFFTag\tCommission\tNote\r\n"shop-20"\t"$1,234.50"\t"hello\tworld"\r\nshop-20\t(2.25)\t"quote ""yes"""\r\nother-20\t0.10\tother\r\n', "\t");
assert.equal(rows.length, 4);
assert.equal(rows[1]?.[2], "hello\tworld");
assert.equal(rows[2]?.[2], 'quote "yes"');
assert.deepEqual(summarizeAmazonReport(rows, { startRow: 2, endRow: 4, tagColumn: 0, amountColumn: 1 }), [
  { tag: "shop-20", cents: "123225", rowCount: 2 },
  { tag: "other-20", cents: "10", rowCount: 1 },
]);
assert.equal(formatReportCents("-225"), "-2.25");
assert.equal(formatReportCents(compareReportCents("123225", "1,200.00")), "32.25");
assert.equal(formatReportCents(compareReportCents("10", "0.20")), "-0.10");
assert.throws(() => compareReportCents("10", "unknown"), /Invalid/);
assert.throws(() => parseAmazonReport('"unclosed', ","), /Unclosed/);
assert.throws(() => parseAmazonReport('"value"x', ","), /Invalid quoted/);
assert.throws(() => summarizeAmazonReport(rows, { startRow: 1, endRow: 4, tagColumn: 0, amountColumn: 1 }), /row 1/);
assert.throws(() => summarizeAmazonReport([["shop-20", "1.234"]], { startRow: 1, endRow: 1, tagColumn: 0, amountColumn: 1 }), /row 1/);
assert.throws(() => summarizeAmazonReport(rows, { startRow: 2, endRow: 4, tagColumn: 0, amountColumn: 0 }), /distinct/);
console.log("Amazon report local review tests passed");
