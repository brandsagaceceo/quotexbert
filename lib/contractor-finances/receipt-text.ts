export type ReceiptSuggestions = {
  merchant: string | null;
  occurredOn: string | null;
  subtotal: string | null;
  tax: string | null;
  total: string | null;
};

function unique(values: string[]): string | null {
  const distinct = [...new Set(values)];
  return distinct.length === 1 ? distinct[0]! : null;
}

export function extractReceiptTextSuggestions(text: string): ReceiptSuggestions {
  const candidates: Record<keyof ReceiptSuggestions, string[]> = {
    merchant: [], occurredOn: [], subtotal: [], tax: [], total: [],
  };
  for (const rawLine of text.split(/[\r\n]+/).slice(0, 500)) {
    const line = rawLine.trim();
    const merchant = /^(?:merchant|store)\s*:\s*(.{1,200})$/i.exec(line);
    if (merchant?.[1]) candidates.merchant.push(merchant[1].trim());
    const date = /^(?:date)\s*:?\s*(\d{4}-\d{2}-\d{2})$/i.exec(line)?.[1];
    if (date) {
      const parsed = new Date(`${date}T00:00:00.000Z`);
      if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date) candidates.occurredOn.push(date);
    }
    const amount = /^(subtotal|sub\s+total|tax|taxes|hst|gst|pst|total)\s*:?\s*\$?\s*(\d{1,8})\.(\d{2})$/i.exec(line);
    if (!amount?.[1] || !amount[2] || !amount[3]) continue;
    const cents = Number(amount[2]) * 100 + Number(amount[3]);
    if (!Number.isSafeInteger(cents) || cents > 1_000_000_000) continue;
    const label = amount[1].toLowerCase().replace(/\s+/g, "");
    const field = label === "subtotal" ? "subtotal" : label === "total" ? "total" : "tax";
    if (field === "total" && cents === 0) continue;
    candidates[field].push(`${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`);
  }
  return {
    merchant: unique(candidates.merchant),
    occurredOn: unique(candidates.occurredOn),
    subtotal: unique(candidates.subtotal),
    tax: unique(candidates.tax),
    total: unique(candidates.total),
  };
}
