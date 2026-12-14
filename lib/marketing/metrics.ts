import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type MetricName = "impression" | "click" | "article_visit" | "outbound_click";
export type CampaignMetrics = Record<MetricName, string>;

export async function getCampaignMetrics(ids: string[]): Promise<Record<string, CampaignMetrics>> {
  const metrics: Record<string, CampaignMetrics> = Object.fromEntries(ids.map((id) => [id, {
    impression: "0", click: "0", article_visit: "0", outbound_click: "0",
  }]));
  if (!ids.length) return metrics;
  const rows = await prisma.$queryRaw<{ campaignId: string; eventName: string; count: string }[]>`
    SELECT "eventData"->>'campaignId' AS "campaignId", "eventName", COUNT(*)::text AS "count"
    FROM "analytics"
    WHERE "eventName" IN ('marketing_ad_impression', 'marketing_ad_click', 'marketing_ad_article_visit', 'marketing_ad_outbound_click')
      AND "eventData"->>'campaignId' IN (${Prisma.join(ids)})
    GROUP BY "eventData"->>'campaignId', "eventName"
  `;
  for (const row of rows) {
    const name = row.eventName.replace(/^marketing_ad_/, "");
    const entry = metrics[row.campaignId];
    if (entry && (name === "impression" || name === "click" || name === "article_visit" || name === "outbound_click")) entry[name] = row.count;
  }
  return metrics;
}
