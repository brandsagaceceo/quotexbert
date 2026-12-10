import { Prisma } from "@prisma/client";
import { FINANCIAL_BASES, FINANCIAL_CATEGORIES } from "@/lib/contractor-finances/policy";
import { prisma } from "@/lib/prisma";

export async function loadFinancialEntries(where: Prisma.ContractorJobFinancialEntryWhereInput) {
  const [entries, totals] = await Promise.all([
    prisma.contractorJobFinancialEntry.findMany({
      where, orderBy: [{ occurredOn: "desc" }, { id: "asc" }], take: 201,
      select: {
        id: true, basis: true, category: true, amountCents: true, description: true, occurredOn: true,
        merchant: true, subtotalCents: true, taxCents: true, receiptPath: true,
      },
    }),
    prisma.contractorJobFinancialEntry.groupBy({
      by: ["basis", "category"], where, _sum: { amountCents: true },
    }),
  ]);
  if (totals.some((item) => !FINANCIAL_BASES.some((basis) => basis === item.basis) ||
    !FINANCIAL_CATEGORIES.some((category) => category === item.category) ||
    (item.basis === "estimated" && item.category === "revenue"))) {
    throw new Error("UNKNOWN_FINANCIAL_CATEGORY");
  }
  return {
    entries: entries.slice(0, 200).map(({ receiptPath, ...entry }) => ({ ...entry, hasReceipt: Boolean(receiptPath) })),
    hasMore: entries.length > 200,
    totals: totals.map((item) => ({ basis: item.basis, category: item.category, amountCents: item._sum.amountCents })),
  };
}
