import { prisma } from "@/lib/prisma";
import { resolveAuthUser } from "@/lib/server-auth";

export async function resolveMarketingAudience(): Promise<"contractors" | "homeowners" | "unknown"> {
  const auth = await resolveAuthUser();
  if ("error" in auth) return "unknown";
  const user = await prisma.user.findUnique({
    where: { id: auth.user.dbUserId },
    select: { role: true, isActive: true },
  });
  if (!user?.isActive) return "unknown";
  if (user.role === "contractor") return "contractors";
  if (user.role === "homeowner") return "homeowners";
  return "unknown";
}
