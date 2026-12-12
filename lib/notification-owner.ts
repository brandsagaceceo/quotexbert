import { resolveAuthUser } from "@/lib/server-auth";

export async function resolveNotificationOwner(requestedId: unknown): Promise<
  { userId: string } | { error: string; status: 400 | 401 | 403 | 404 }
> {
  const result = await resolveAuthUser();
  if ("error" in result) return result;
  if (typeof requestedId !== "string" || !requestedId) {
    return { error: "User ID required", status: 400 } as const;
  }
  if (requestedId !== result.user.dbUserId && requestedId !== result.user.clerkUserId) {
    return { error: "Forbidden", status: 403 } as const;
  }
  return { userId: result.user.dbUserId };
}
