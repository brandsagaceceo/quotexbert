type UserRole = "homeowner" | "contractor" | "admin";
type RoleProfile = { role: UserRole | undefined; profilePhoto: string | undefined };

const pendingRoles = new Map<string, Promise<RoleProfile>>();

export function fetchUserRole(clerkUserId: string): Promise<RoleProfile> {
  const pending = pendingRoles.get(clerkUserId);
  if (pending) return pending;

  const request = fetch("/api/user/role", { cache: "no-store" })
    .then(async (response): Promise<RoleProfile> => {
      if (!response.ok) throw new Error(`Loading user role failed (HTTP ${response.status})`);
      const data: unknown = await response.json();
      if (!data || typeof data !== "object") throw new Error("Invalid user role response");
      const profile = data as { role?: unknown; profilePhoto?: unknown };
      if (profile.role != null && profile.role !== "homeowner" &&
          profile.role !== "contractor" && profile.role !== "admin") {
        throw new Error("Invalid user role response");
      }
      if (profile.profilePhoto != null && typeof profile.profilePhoto !== "string") {
        throw new Error("Invalid user profile photo response");
      }
      return {
        role: profile.role === "homeowner" || profile.role === "contractor" || profile.role === "admin"
          ? profile.role : undefined,
        profilePhoto: typeof profile.profilePhoto === "string" ? profile.profilePhoto : undefined,
      };
    })
    .finally(() => {
      if (pendingRoles.get(clerkUserId) === request) pendingRoles.delete(clerkUserId);
    });
  pendingRoles.set(clerkUserId, request);
  return request;
}
