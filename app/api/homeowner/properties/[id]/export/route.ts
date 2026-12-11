import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { resolveHomeownerIdentity } from "@/lib/homeowner-auth";
import { areHomeownerPropertiesEnabled } from "@/lib/homeowner-properties";
import { arePropertyRecordCostBasesEnabled, arePropertyRecordProjectLinksEnabled, arePropertyRecordsEnabled } from "@/lib/homeowner-property-records";
import { arePropertyDocumentsEnabled, authorizePropertyDocuments } from "@/lib/homeowner-property-documents";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const MAX_ITEMS = 1000;

export async function GET(_request: Request, { params }: Context) {
  try {
    if (!areHomeownerPropertiesEnabled() || process.env.HOMEOWNER_PROPERTY_EXPORT_ENABLED !== "true")
      return NextResponse.json({ error: "Property export is not enabled." }, { status: 503, headers });
    const identity = await resolveHomeownerIdentity();
    if (!identity.success) return NextResponse.json({ error: identity.error }, { status: identity.status, headers });
    const { id } = await params;
    const where = { id, homeownerId: { in: identity.homeownerIds } };
    const historyIncluded = arePropertyRecordsEnabled();
    const costBasisIncluded = arePropertyRecordCostBasesEnabled();
    const projectLinksIncluded = arePropertyRecordProjectLinksEnabled();
    const documentsIncluded = arePropertyDocumentsEnabled();
    if (documentsIncluded) {
      const documentsAccess = await authorizePropertyDocuments(id);
      if (documentsAccess.response) return documentsAccess.response;
    }
    const result = await prisma.$transaction(async (tx) => {
      const property = await tx.homeownerProperty.findFirst({
        where, select: { id: true, name: true, address: true, notes: true, createdAt: true, updatedAt: true },
      });
      if (!property) return null;
      const projects = await tx.savedProjectProperty.findMany({
        where: { property: where, project: { homeownerId: { in: identity.homeownerIds } } },
        select: { project: { select: { id: true, title: true, description: true, category: true, status: true, budget: true, createdAt: true, updatedAt: true } } },
        orderBy: { projectId: "asc" }, take: MAX_ITEMS + 1,
      });
      const history = historyIncluded ? await tx.homeownerPropertyRecord.findMany({
        where: { property: where }, orderBy: { id: "asc" }, take: MAX_ITEMS + 1,
        select: { id: true, kind: true, title: true, occurredOn: true, contractorName: true, costCents: true, notes: true, createdAt: true, updatedAt: true },
      }) : [];
      const documents = documentsIncluded ? await tx.homeownerPropertyDocument.findMany({
        where: { property: where }, orderBy: { id: "asc" }, take: MAX_ITEMS + 1,
        select: { id: true, title: true, kind: true, occurredOn: true, contentType: true, state: true, projectId: true, createdAt: true, updatedAt: true },
      }) : [];
      if (projects.length > MAX_ITEMS || history.length > MAX_ITEMS || documents.length > MAX_ITEMS) return "too_many" as const;
      const ids = history.map((entry) => entry.id);
      const bases = costBasisIncluded ? await tx.homeownerPropertyRecordCostBasis.findMany({
        where: { recordId: { in: ids }, record: { property: where } }, select: { recordId: true, recordUpdatedAt: true, basis: true },
      }) : [];
      const links = projectLinksIncluded ? await tx.homeownerPropertyRecordProject.findMany({
        where: { recordId: { in: ids }, record: { property: where }, project: { homeownerId: { in: identity.homeownerIds }, propertyLink: { property: where } } },
        select: { recordId: true, projectId: true },
      }) : [];
      const currentProjectIds = new Set(projects.map((entry) => entry.project.id));
      return {
        format: "quotexbert-property-summary-v1", generatedAt: new Date().toISOString(), property,
        projects: projects.map((entry) => entry.project),
        history: { included: historyIncluded, costBasisIncluded, projectLinksIncluded,
          items: historyIncluded ? history.map((entry) => {
            const basis = bases.find((item) => item.recordId === entry.id && item.recordUpdatedAt.getTime() === entry.updatedAt.getTime());
            return { ...entry, costBasis: entry.costCents !== null && (basis?.basis === "actual" || basis?.basis === "estimated") ? basis.basis : "unspecified",
              projectId: links.find((item) => item.recordId === entry.id)?.projectId ?? null };
          }) : null },
        documents: { included: documentsIncluded, fileContentsIncluded: false, items: documentsIncluded ? documents.map(({ projectId, ...document }) => ({
          ...document, recordedProjectId: projectId, currentProjectId: projectId && currentProjectIds.has(projectId) ? projectId : null,
        })) : null },
        limitations: ["File contents, photographs, quotes, appointments and messages are not included.", "Records and labels are user-provided and not verified.", "This summary is not a complete backup or an importable Passport."],
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    if (!result) return NextResponse.json({ error: "Property not found." }, { status: 404, headers });
    if (result === "too_many")
      return NextResponse.json({ error: "This property has too many entries for one summary. Contact support for an export." }, { status: 413, headers });
    if (Buffer.byteLength(JSON.stringify(result), "utf8") > 5 * 1024 * 1024)
      return NextResponse.json({ error: "This property summary is too large to download. Contact support for an export." }, { status: 413, headers });
    return NextResponse.json(result, { headers: { ...headers, "Content-Disposition": 'attachment; filename="quotexbert-property-summary.json"' } });
  } catch (error) {
    console.error("[PROPERTY EXPORT] Export failed", error);
    return NextResponse.json({ error: "Unable to export the property summary." }, { status: 500, headers });
  }
}
