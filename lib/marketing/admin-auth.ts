import { prisma } from "@/lib/prisma";
import { resolveSeoAdmin } from "@/lib/seo/admin-auth";

export async function resolveMarketingAdmin() {
  const admin = await resolveSeoAdmin();
  if (!admin) return null;
  const user = await prisma.user.findUnique({
    where: { id: admin.id },
    select: { isActive: true },
  });
  return user?.isActive ? admin : null;
}
