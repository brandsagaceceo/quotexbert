import { prisma } from "@/lib/prisma";
import { isInspirationImageReconciliationEnabled } from "@/lib/inspiration/feature-flags";
import { deleteInspirationImage, isInspirationImagePath } from "@/lib/inspiration/media";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function reconcileInspirationImages(now = new Date()): Promise<{
  checked: number; retained: number; deletionAttempts: number; failed: number;
}> {
  if (!isInspirationImageReconciliationEnabled()) throw new Error("INSPIRATION_IMAGE_RECONCILIATION_DISABLED");
  const candidates = await prisma.inspirationImageObject.findMany({
    where: { nextCheckAt: { lte: now } },
    orderBy: [{ nextCheckAt: "asc" }, { pathname: "asc" }],
    take: 100,
    select: { pathname: true },
  });
  const result = { checked: 0, retained: 0, deletionAttempts: 0, failed: 0 };
  for (const candidate of candidates) {
    try {
      const decision = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ pathname: string; ownerId: string; state: string; nextCheckAt: Date }>>`
          SELECT "pathname", "ownerId", "state", "nextCheckAt"
          FROM "inspiration_image_objects" WHERE "pathname" = ${candidate.pathname} FOR UPDATE
        `;
        const object = rows[0];
        if (!object || object.nextCheckAt > now) return "skip" as const;
        const defer = async (reason: "invalid" | "owner-mismatch" | "still-referenced") => {
          await tx.inspirationImageObject.update({
            where: { pathname: object.pathname },
            data: { nextCheckAt: new Date(now.getTime() + DAY_MS) },
          });
          return reason;
        };
        if (!["pending", "attached", "deleting"].includes(object.state) ||
            !isInspirationImagePath(object.pathname) ||
            !object.pathname.startsWith(`inspiration-submissions/${object.ownerId}/`)) {
          return defer("invalid");
        }
        const posts = await tx.inspirationPost.findMany({
          where: { OR: [{ imagePath: object.pathname }, { additionalImages: { some: { imagePath: object.pathname } } }] },
          select: { id: true, authorId: true, status: true, author: { select: { isActive: true } } },
        });
        if (posts.some((post) => post.authorId !== object.ownerId)) return defer("owner-mismatch");
        if (posts.length && object.state !== "deleting") {
          await tx.inspirationImageObject.update({
            where: { pathname: object.pathname },
            data: { state: "attached", nextCheckAt: new Date(now.getTime() + DAY_MS) },
          });
          return "retain" as const;
        }
        if (posts.some((post) => post.author.isActive || post.status !== "hidden")) return defer("still-referenced");
        if (posts.length) {
          await tx.inspirationPost.updateMany({
            where: { id: { in: posts.map((post) => post.id) }, authorId: object.ownerId, imagePath: object.pathname },
            data: { imagePath: null },
          });
          await tx.inspirationPostImage.deleteMany({
            where: { postId: { in: posts.map((post) => post.id) }, imagePath: object.pathname },
          });
        }
        await tx.inspirationImageObject.update({
          where: { pathname: object.pathname },
          data: { state: "deleting", nextCheckAt: new Date(now.getTime() + DAY_MS) },
        });
        return "delete" as const;
      });
      if (decision === "skip") continue;
      result.checked++;
      if (decision === "retain") { result.retained++; continue; }
      if (decision !== "delete") {
        result.failed++;
        console.error("[INSPIRATION IMAGE RECONCILIATION] Object needs review", { reason: decision });
        continue;
      }
      result.deletionAttempts++;
      await deleteInspirationImage(candidate.pathname);
    } catch (error) {
      result.failed++;
      console.error("[INSPIRATION IMAGE RECONCILIATION] Check failed", { errorType: error instanceof Error ? error.name : "UnknownError" });
    }
  }
  return result;
}
