CREATE TABLE "contractor_introductory_trials" (
    "id" TEXT NOT NULL,
    "contractorId" TEXT NOT NULL,
    "proposedPlanId" TEXT NOT NULL,
    "stripeCheckoutSessionId" TEXT,
    "stripeSubscriptionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'available',
    "trialStart" TIMESTAMP(3),
    "trialEnd" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contractor_introductory_trials_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "contractor_introductory_trials_contractorId_key"
    ON "contractor_introductory_trials"("contractorId");

CREATE UNIQUE INDEX "contractor_introductory_trials_stripeCheckoutSessionId_key"
    ON "contractor_introductory_trials"("stripeCheckoutSessionId");

CREATE UNIQUE INDEX "contractor_introductory_trials_stripeSubscriptionId_key"
    ON "contractor_introductory_trials"("stripeSubscriptionId");

CREATE INDEX "contractor_introductory_trials_status_trialEnd_idx"
    ON "contractor_introductory_trials"("status", "trialEnd");

ALTER TABLE "contractor_introductory_trials"
    ADD CONSTRAINT "contractor_introductory_trials_contractorId_fkey"
    FOREIGN KEY ("contractorId") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
