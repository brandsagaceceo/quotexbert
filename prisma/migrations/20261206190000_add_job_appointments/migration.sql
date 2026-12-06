CREATE TABLE "job_appointments" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "homeownerId" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "timeZone" TEXT NOT NULL DEFAULT 'America/Toronto',
    "durationMinutes" INTEGER NOT NULL DEFAULT 60,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "note" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "job_appointments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "job_appointments_durationMinutes_check" CHECK ("durationMinutes" IN (30, 60, 90, 120, 180, 240)),
    CONSTRAINT "job_appointments_status_check" CHECK ("status" IN ('requested', 'confirmed', 'declined', 'cancelled'))
);

CREATE INDEX "job_appointments_jobId_status_startsAt_idx"
    ON "job_appointments"("jobId", "status", "startsAt");
CREATE INDEX "job_appointments_homeownerId_startsAt_idx"
    ON "job_appointments"("homeownerId", "startsAt");
CREATE INDEX "job_appointments_contractorId_startsAt_idx"
    ON "job_appointments"("contractorId", "startsAt");

ALTER TABLE "job_appointments"
    ADD CONSTRAINT "job_appointments_jobId_fkey"
    FOREIGN KEY ("jobId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_appointments"
    ADD CONSTRAINT "job_appointments_homeownerId_fkey"
    FOREIGN KEY ("homeownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_appointments"
    ADD CONSTRAINT "job_appointments_contractorId_fkey"
    FOREIGN KEY ("contractorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "job_appointments"
    ADD CONSTRAINT "job_appointments_requestedById_fkey"
    FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
