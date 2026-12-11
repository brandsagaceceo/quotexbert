import { NextResponse } from "next/server";
import { areHomeownerPropertiesEnabled } from "@/lib/homeowner-properties";
import { resolveHomeownerIdentity } from "@/lib/homeowner-auth";
import { prisma } from "@/lib/prisma";

export const documentHeaders = { "Cache-Control": "private, no-store" };
export const MAX_PROPERTY_DOCUMENT_BYTES = 5 * 1024 * 1024;
const kinds = ["invoice", "receipt", "warranty", "maintenance", "before_photo", "progress_photo", "after_photo", "other"] as const;
const types = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;

export function arePropertyDocumentsEnabled(): boolean {
  return areHomeownerPropertiesEnabled() &&
    process.env.HOMEOWNER_PROPERTY_DOCUMENTS_ENABLED === "true" &&
    process.env.HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY === "true";
}

export async function authorizePropertyDocuments(id: string) {
  if (!arePropertyDocumentsEnabled())
    return { response: NextResponse.json({ error: "Property documents are not enabled." }, { status: 503, headers: documentHeaders }) };
  const identity = await resolveHomeownerIdentity();
  if (!identity.success)
    return { response: NextResponse.json({ error: identity.error }, { status: identity.status, headers: documentHeaders }) };
  const erasure = await prisma.homeownerPropertyDocumentErasure.findUnique({
    where: { principalId: identity.user.clerkUserId }, select: { principalId: true },
  });
  if (erasure) return { response: NextResponse.json({ error: "Property documents are unavailable for a deleted account." }, { status: 403, headers: documentHeaders }) };
  const where = { id, homeownerId: { in: identity.homeownerIds }, homeowner: { isActive: true } };
  const property = await prisma.homeownerProperty.findFirst({ where, select: { id: true } });
  if (!property) return { response: NextResponse.json({ error: "Property not found." }, { status: 404, headers: documentHeaders }) };
  return { where, homeownerIds: identity.homeownerIds };
}

export function parsePropertyDocument(value: unknown): {
  title: string; kind: typeof kinds[number]; occurredOn: string | null; contentType: typeof types[number]; projectId: string | null;
} | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const kind = kinds.find((candidate) => candidate === input.kind);
  const contentType = types.find((candidate) => candidate === input.contentType);
  if (typeof input.title !== "string" || !input.title.trim() || input.title.trim().length > 120 ||
      !kind || !contentType || (kind.endsWith("_photo") && contentType === "application/pdf") ||
      (input.projectId !== null && input.projectId !== undefined &&
        (typeof input.projectId !== "string" || !input.projectId || input.projectId.length > 200))) return null;
  let occurredOn: string | null = null;
  if (input.occurredOn !== null && input.occurredOn !== "") {
    if (typeof input.occurredOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.occurredOn)) return null;
    const date = new Date(`${input.occurredOn}T00:00:00.000Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== input.occurredOn) return null;
    occurredOn = input.occurredOn;
  }
  return {
    title: input.title.trim(),
    kind,
    contentType,
    occurredOn,
    projectId: typeof input.projectId === "string" ? input.projectId : null,
  };
}
