export type AmazonReportRow = string[];

export function parseAmazonReport(text: string, delimiter: "\t" | ","): AmazonReportRow[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  const input = text.replace(/^\uFEFF/, "");

  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    if (quoted) {
      if (character === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          quoted = false;
          closedQuote = true;
        }
      } else {
        field += character;
      }
    } else if (character === delimiter) {
      row.push(field);
      field = "";
      closedQuote = false;
    } else if (character === "\n" || character === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      closedQuote = false;
      if (character === "\r" && input[index + 1] === "\n") index++;
    } else if (character === '"' && !field && !closedQuote) {
      quoted = true;
    } else {
      if (closedQuote || character === '"') throw new Error("Invalid quoted field.");
      field += character;
    }
  }
  if (quoted) throw new Error("Unclosed quoted field.");
  if (row.length || field || closedQuote) {
    row.push(field);
    rows.push(row);
  }
  if (!rows.length) throw new Error("The report is empty.");
  return rows;
}

function parseCents(value: string): bigint {
  const trimmed = value.trim();
  const negative = trimmed.startsWith("(") && trimmed.endsWith(")");
  const raw = negative ? trimmed.slice(1, -1).trim() : trimmed;
  const match = raw.match(/^(-)?\$?((?:\d{1,3}(?:,\d{3})+|\d+))(?:\.(\d{1,2}))?$/);
  if (!match || (negative && match[1]) || (match[2] || "").replace(/,/g, "").length > 12)
    throw new Error("Invalid commission amount.");
  const dollars = BigInt((match[2] || "").replace(/,/g, ""));
  const cents = BigInt((match[3] || "").padEnd(2, "0"));
  const amount = dollars * BigInt(100) + cents;
  return negative || match[1] ? -amount : amount;
}

export function summarizeAmazonReport(
  rows: AmazonReportRow[],
  options: { startRow: number; endRow: number; tagColumn: number; amountColumn: number },
): { tag: string; cents: string; rowCount: number }[] {
  const { startRow, endRow, tagColumn, amountColumn } = options;
  if (
    !Number.isInteger(startRow) ||
    !Number.isInteger(endRow) ||
    !Number.isInteger(tagColumn) ||
    !Number.isInteger(amountColumn) ||
    startRow < 1 ||
    endRow < startRow ||
    endRow > rows.length ||
    tagColumn < 0 ||
    amountColumn < 0 ||
    tagColumn === amountColumn
  ) throw new Error("Select valid, distinct columns and a valid row range.");

  const totals = new Map<string, { cents: bigint; rowCount: number }>();
  for (let index = startRow - 1; index < endRow; index++) {
    const row = rows[index];
    const tag = row?.[tagColumn]?.trim();
    const value = row?.[amountColumn];
    if (!tag || tag.length > 128 || value === undefined)
      throw new Error(`Missing tracking ID or commission amount on row ${index + 1}.`);
    let amount: bigint;
    try {
      amount = parseCents(value);
    } catch {
      throw new Error(`Invalid commission amount on row ${index + 1}.`);
    }
    const current = totals.get(tag) || { cents: BigInt(0), rowCount: 0 };
    current.cents += amount;
    current.rowCount++;
    totals.set(tag, current);
  }
  return Array.from(totals, ([tag, result]) => ({
    tag,
    cents: result.cents.toString(),
    rowCount: result.rowCount,
  }));
}

export function formatReportCents(cents: string): string {
  const value = BigInt(cents);
  const absolute = value < BigInt(0) ? -value : value;
  return `${value < BigInt(0) ? "-" : ""}${absolute / BigInt(100)}.${(absolute % BigInt(100)).toString().padStart(2, "0")}`;
}

export function compareReportCents(reportedCents: string, referenceAmount: string): string {
  return (BigInt(reportedCents) - parseCents(referenceAmount)).toString();
}
