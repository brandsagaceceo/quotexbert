import { prisma } from "@/lib/prisma";

export async function deactivateDeletedAccount(principalId: string): Promise<void> {
  const where = { OR: [{ id: principalId }, { clerkUserId: principalId }] };
  if (process.env.HOMEOWNER_PROPERTY_DOCUMENTS_DATABASE_READY !== "true") {
    await prisma.user.updateMany({ where, data: { isActive: false } });
    return;
  }
  await prisma.$transaction(async (tx) => {
    await tx.homeownerPropertyDocumentErasure.upsert({
      where: { principalId },
      create: { principalId, nextCheckAt: new Date() },
      update: { nextCheckAt: new Date() },
    });
    await tx.user.updateMany({ where, data: { isActive: false } });
  });
}
