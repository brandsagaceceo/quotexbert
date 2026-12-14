import { prisma } from "@/lib/prisma";
import { deleteInspirationImage } from "@/lib/inspiration/media";

export async function deactivateDeletedAccount(principalId: string): Promise<void> {
  const where = { OR: [{ id: principalId }, { clerkUserId: principalId }] };
  const documentsReady = process.env.HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY === "true";
  const galleryReady = process.env.INSPIRATION_GALLERY_DATABASE_READY === "true";
  const registryReady = process.env.INSPIRATION_IMAGE_REGISTRY_DATABASE_READY === "true";
  if (!documentsReady && !galleryReady && !registryReady) {
    await prisma.user.updateMany({ where, data: { isActive: false } });
    return;
  }
  const userIds = await prisma.$transaction(async (tx) => {
    const users = galleryReady || registryReady
      ? await tx.user.findMany({ where, select: { id: true }, orderBy: { id: "asc" } })
      : [];
    for (const user of users) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
    }
    if (documentsReady) {
      await tx.homeownerPropertyDocumentErasure.upsert({
        where: { principalId },
        create: { principalId, nextCheckAt: new Date() },
        update: { nextCheckAt: new Date() },
      });
    }
    await tx.user.updateMany({ where, data: { isActive: false } });
    if (users.length) {
      await tx.inspirationPost.updateMany({
        where: {
          authorId: { in: users.map((user) => user.id) },
          ...(registryReady ? {} : { additionalImages: { some: {} } }),
        },
        data: { status: "hidden", publishedAt: null, scheduledFor: null },
      });
      if (registryReady) {
        await tx.inspirationImageObject.updateMany({
          where: { ownerId: { in: users.map((user) => user.id) } },
          data: { state: "deleting", nextCheckAt: new Date() },
        });
      }
    }
    return users.map((user) => user.id);
  });
  if (!galleryReady || registryReady || !userIds.length) return;
  const images = await prisma.inspirationPostImage.findMany({
    where: { post: { authorId: { in: userIds } } },
    select: { id: true, imagePath: true, post: { select: { authorId: true } } },
  });
  for (const image of images) {
    if (!image.imagePath.startsWith(`inspiration-submissions/${image.post.authorId}/`)) {
      throw new Error("INSPIRATION_IMAGE_OWNER_MISMATCH");
    }
    await deleteInspirationImage(image.imagePath);
    await prisma.inspirationPostImage.deleteMany({ where: { id: image.id, imagePath: image.imagePath } });
  }
}
