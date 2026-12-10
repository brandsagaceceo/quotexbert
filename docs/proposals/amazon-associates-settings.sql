-- PROPOSAL ONLY: inspect production schema and migration history, verify a
-- recoverable backup, and obtain explicit approval before applying.
-- Requires the existing seo_publishing_settings table.
ALTER TABLE "seo_publishing_settings" ADD COLUMN "amazonCanadaTag" TEXT;
ALTER TABLE "seo_publishing_settings"
  ADD COLUMN "inspirationDraftDays" INTEGER;
