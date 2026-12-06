import { normalizeQuoteDraft, type QuoteLineItem } from './quote-validation';

export function reconcileQuoteItems<T extends QuoteLineItem>(
  items: T[],
  scope: string,
) {
  const normalized = normalizeQuoteDraft({
    scope,
    totalCost: 0,
    laborCost: 0,
    materialCost: 0,
    items: items.map(item => ({
      ...item,
      ...(item.category === 'material' ? { category: 'materials' } : {}),
      quantity: item.quantity > 0 ? item.quantity : 1,
    })),
  });
  return { ...normalized, items: normalized.items as T[] };
}
