-- REVIEW PROPOSAL ONLY. Depends on homeowner-property-documents.sql.
-- Do not apply to production without explicit approval, migration-history
-- review and a verified recovery point.
CREATE TABLE "job_progress_photo_shares" (
  "documentId" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "jobVersion" TIMESTAMP(3) NOT NULL,
  "contractorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "job_progress_photo_shares_pkey" PRIMARY KEY ("documentId"),
  CONSTRAINT "job_progress_photo_shares_documentId_fkey"
    FOREIGN KEY ("documentId") REFERENCES "homeowner_property_documents"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "job_progress_photo_shares_jobId_contractorId_idx"
  ON "job_progress_photo_shares"("jobId", "contractorId");

CREATE TABLE "job_progress_photo_upload_consents" (
  "jobId" TEXT NOT NULL,
  "jobVersion" TIMESTAMP(3) NOT NULL,
  "contractorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "job_progress_photo_upload_consents_pkey" PRIMARY KEY ("jobId"),
  CONSTRAINT "job_progress_photo_upload_consents_jobId_fkey"
    FOREIGN KEY ("jobId") REFERENCES "leads"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
