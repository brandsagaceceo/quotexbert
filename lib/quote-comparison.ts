type ComparableQuote = { id: string; job: { id: string } };

export function updateQuoteComparison(
  selectedIds: string[],
  quote: ComparableQuote,
  available: ComparableQuote[],
): { ids: string[]; error: string | null } {
  const selected = selectedIds.filter((id) => available.some((item) => item.id === id));
  if (selected.includes(quote.id)) {
    return { ids: selected.filter((id) => id !== quote.id), error: null };
  }
  if (!available.some((item) => item.id === quote.id && item.job.id === quote.job.id)) {
    return { ids: selected, error: "This quote is no longer available." };
  }
  if (selected.length >= 3) {
    return { ids: selected, error: "Choose up to three quotes to compare." };
  }
  if (selected.some((id) => available.find((item) => item.id === id)?.job.id !== quote.job.id)) {
    return { ids: selected, error: "Choose quotes for the same project." };
  }
  return { ids: [...selected, quote.id], error: null };
}
