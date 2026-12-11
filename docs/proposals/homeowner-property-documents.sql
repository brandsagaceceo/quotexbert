-- REVIEW PROPOSAL ONLY. Depends on homeowner-properties.sql. Never apply to
-- production without explicit approval, migration-history review and backup.
CREATE TABLE "homeowner_property_documents" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "projectId" TEXT,
  "title" VARCHAR(120) NOT NULL,
  "kind" VARCHAR(24) NOT NULL,
  "occurredOn" VARCHAR(10),
  "contentType" VARCHAR(40) NOT NULL,
  "state" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "homeowner_property_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "homeowner_property_documents_propertyId_fkey" FOREIGN KEY ("propertyId")
    REFERENCES "homeowner_properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "homeowner_property_documents_projectId_fkey" FOREIGN KEY ("projectId")
    REFERENCES "saved_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "homeowner_property_documents_kind_check"
    CHECK ("kind" IN ('invoice', 'receipt', 'warranty', 'maintenance', 'before_photo', 'progress_photo', 'after_photo', 'other')),
  CONSTRAINT "homeowner_property_documents_type_check"
    CHECK ("contentType" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT "homeowner_property_documents_state_check"
    CHECK ("state" IN ('pending', 'uploading', 'active', 'deleting'))
);
CREATE INDEX "homeowner_property_documents_propertyId_occurredOn_idx"
  ON "homeowner_property_documents"("propertyId", "occurredOn");

-- This detached registry survives property/account deletion so that uncertain
-- uploads and deletions can continue to be reconciled.
CREATE TABLE "homeowner_property_document_objects" (
  "documentId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "state" VARCHAR(16) NOT NULL DEFAULT 'pending',
  "nextCheckAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "homeowner_property_document_objects_pkey" PRIMARY KEY ("documentId"),
  CONSTRAINT "homeowner_property_document_objects_state_check"
    CHECK ("state" IN ('pending', 'attached', 'deleting'))
);
CREATE INDEX "homeowner_property_document_objects_nextCheckAt_idx"
  ON "homeowner_property_document_objects"("nextCheckAt");

-- Persistent Clerk identity markers prevent late events or in-flight uploads
-- from reintroducing property files after an account deletion event.
CREATE TABLE "homeowner_property_document_erasures" (
  "principalId" TEXT NOT NULL,
  "nextCheckAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "homeowner_property_document_erasures_pkey" PRIMARY KEY ("principalId")
);
CREATE INDEX "homeowner_property_document_erasures_nextCheckAt_idx"
  ON "homeowner_property_document_erasures"("nextCheckAt");
