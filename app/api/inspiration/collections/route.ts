import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";
import { areInspirationCollectionsReady, canWriteInspirationContent } from "@/lib/inspiration/feature-flags";
import { isSafeInspirationText, reviewedInspirationImageWhere } from "@/lib/inspiration/safety";
import { readBoundedJson } from "@/lib/bounded-json-body";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store" };
class CollectionLimitError extends Error {}

export async function GET() {
  if (!areInspirationCollectionsReady()) return NextResponse.json({ available: false, collections: [] }, { headers: noStore });
  const auth = await resolveAuthUser();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: noStore });
  try {
    const user = await prisma.user.findUnique({ where: { id: auth.user.dbUserId }, select: { isActive: true } });
    if (!user?.isActive) return NextResponse.json({ error: "Account is unavailable." }, { status: 403, headers: noStore });
    const collections = await prisma.inspirationCollection.findMany({
      where: { userId: auth.user.dbUserId },
      select: { id: true, name: true, _count: { select: { items: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50,
    });
    return NextResponse.json({ available: true, collections }, { headers: noStore });
  } catch (error) {
    console.error("[INSPIRATION_COLLECTIONS] Could not load collections", error);
    return NextResponse.json({ error: "Unable to load collections." }, { status: 500, headers: noStore });
  }
}

export async function POST(request: Request) {
  if (!areInspirationCollectionsReady() || !canWriteInspirationContent()) return NextResponse.json({ error: "Collections are unavailable." }, { status: 503 });
  const auth = await resolveAuthUser();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return NextResponse.json({ error: "JSON is required." }, { status: 415 });
  try {
    const user = await prisma.user.findUnique({ where: { id: auth.user.dbUserId }, select: { isActive: true } });
    if (!user?.isActive) return NextResponse.json({ error: "Account is unavailable." }, { status: 403 });
    const body = await readBoundedJson(request, 4096);
    if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Invalid collection request." }, { status: 400 });
    const value = body as Record<string, unknown>;
    const userId = auth.user.dbUserId;
    if (value.action === "create") {
      const name = typeof value.name === "string" ? value.name.trim() : "";
      if (!name || name.length > 80 || !isSafeInspirationText(name)) return NextResponse.json({ error: "Choose a name without contact details or links." }, { status: 400 });
      const collection = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inspiration-collections:${userId}`}))`;
        if (await tx.inspirationCollection.count({ where: { userId } }) >= 50) throw new CollectionLimitError();
        return tx.inspirationCollection.create({ data: { userId, name }, select: { id: true, name: true } });
      });
      return NextResponse.json({ collection }, { status: 201, headers: noStore });
    }
    if (!["add", "remove", "delete"].some((action) => action === value.action) ||
        typeof value.collectionId !== "string" || !value.collectionId || value.collectionId.length > 100)
      return NextResponse.json({ error: "Invalid collection request." }, { status: 400 });
    const collection = await prisma.inspirationCollection.findFirst({ where: { id: value.collectionId, userId }, select: { id: true } });
    if (!collection) return NextResponse.json({ error: "Collection not found." }, { status: 404 });
    if (value.action === "delete") {
      await prisma.inspirationCollection.deleteMany({ where: { id: collection.id, userId } });
      return NextResponse.json({ success: true }, { headers: noStore });
    }
    if (typeof value.slug !== "string" || !value.slug || value.slug.length > 150) return NextResponse.json({ error: "Choose a saved post." }, { status: 400 });
    const post = await prisma.inspirationPost.findFirst({
      where: { slug: value.slug, status: "published", publishedAt: { not: null }, ...reviewedInspirationImageWhere, saves: { some: { userId } } },
      select: { id: true, authorId: true },
    });
    if (!post) return NextResponse.json({ error: "Saved post not found." }, { status: 404 });
    const blocked = await prisma.inspirationBlock.findFirst({
      where: { OR: [{ blockerId: userId, blockedId: post.authorId }, { blockerId: post.authorId, blockedId: userId }] }, select: { blockerId: true },
    });
    if (blocked) return NextResponse.json({ error: "Saved post not found." }, { status: 404 });
    if (value.action === "add") {
      await prisma.inspirationCollectionItem.upsert({
        where: { collectionId_postId: { collectionId: collection.id, postId: post.id } },
        create: { collectionId: collection.id, userId, postId: post.id }, update: {},
      });
    } else {
      await prisma.inspirationCollectionItem.deleteMany({ where: { collectionId: collection.id, userId, postId: post.id } });
    }
    return NextResponse.json({ success: true }, { headers: noStore });
  } catch (error) {
    if (error instanceof CollectionLimitError) return NextResponse.json({ error: "You can create up to 50 collections." }, { status: 429 });
    if (typeof error === "object" && error && "code" in error && error.code === "P2002") return NextResponse.json({ error: "A collection with this name already exists." }, { status: 409 });
    console.error("[INSPIRATION_COLLECTIONS] Could not update collection", error);
    return NextResponse.json({ error: "Unable to update collection." }, { status: 500 });
  }
}
