const DEFAULT_ADMIN_EMAILS = "brandsagaceo@gmail.com,quotexbert@gmail.com";

export function isConfiguredAdminEmail(
  email: string | null | undefined,
): boolean {
  if (!email) return false;
  const configuredEmails = (process.env.ADMIN_EMAILS || DEFAULT_ADMIN_EMAILS)
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return configuredEmails.includes(email.trim().toLowerCase());
}
