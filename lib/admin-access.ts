export const ADMIN_EMAILS: readonly string[] = [
  "brandsagaceo@gmail.com",
  "quotexbert@gmail.com",
];

export function isAdminUser(
  user: { email?: string | null } | null | undefined,
): boolean {
  return Boolean(user?.email && ADMIN_EMAILS.includes(user.email));
}
