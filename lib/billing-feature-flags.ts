export function isBillingFeatureEnabled(
  feature: string,
  environment: NodeJS.ProcessEnv = process.env,
): boolean {
  if (environment[`${feature}_ENABLED`] !== "true") return false;
  return (
    environment.NODE_ENV !== "production" ||
    environment[`${feature}_LIVE_APPROVED`] === "true"
  );
}
