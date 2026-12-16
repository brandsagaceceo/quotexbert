import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { isConfiguredAdminEmail } from "@/lib/seo/admin-emails";

export async function resolveSeoAdmin() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return null;

  const user = await prisma.user.findFirst({
    where: {
      OR: [{ clerkUserId }, { id: clerkUserId }],
    },
    select: { id: true, email: true },
  });
  if (!user || !isConfiguredAdminEmail(user.email)) {
    return null;
  }

  return { id: user.id };
}
