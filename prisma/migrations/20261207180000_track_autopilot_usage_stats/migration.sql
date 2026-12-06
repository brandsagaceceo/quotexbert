ALTER TABLE "contractor_autopilot_runs"
    ADD COLUMN "qualificationQuestionsCount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "contractor_autopilot_runs"
    ADD CONSTRAINT "contractor_autopilot_runs_qualificationQuestionsCount_check"
    CHECK ("qualificationQuestionsCount" >= 0);
