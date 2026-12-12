export function isSeoPublishingSchemaReady(): boolean {
  return process.env.SEO_PUBLISHING_SCHEMA_READY === "true";
}

export function areAmazonSettingsReady(): boolean {
  return isSeoPublishingSchemaReady() &&
    process.env.AMAZON_ASSOCIATES_SETTINGS_DATABASE_READY === "true";
}

export function areSeoContentProposalsReady(): boolean {
  return isSeoPublishingSchemaReady() &&
    process.env.SEO_CONTENT_UPDATE_PROPOSALS_DATABASE_READY === "true";
}
