INSERT INTO "users" ("id", "email", "role", "updatedAt") VALUES
  ('launch-homeowner', 'homeowner@example.invalid', 'homeowner', CURRENT_TIMESTAMP),
  ('launch-contractor', 'contractor@example.invalid', 'contractor', CURRENT_TIMESTAMP);

INSERT INTO "leads" ("id", "title", "description", "category", "homeownerId", "updatedAt")
VALUES ('launch-job', 'Existing job', 'Fictional', 'painting', 'launch-homeowner', CURRENT_TIMESTAMP);

INSERT INTO "conversations" ("id", "jobId", "homeownerId", "contractorId", "updatedAt")
VALUES ('launch-conversation', 'launch-job', 'launch-homeowner', 'launch-contractor', CURRENT_TIMESTAMP);

INSERT INTO "quotes" ("id", "conversationId", "jobId", "contractorId", "title", "description", "scope", "totalCost", "updatedAt")
VALUES ('launch-quote', 'launch-conversation', 'launch-job', 'launch-contractor', 'Existing quote', 'Fictional', 'Paint', 120, CURRENT_TIMESTAMP);

INSERT INTO "saved_projects" ("id", "homeownerId", "title", "description", "category", "updatedAt")
VALUES ('launch-project', 'launch-homeowner', 'Existing project', 'Fictional', 'painting', CURRENT_TIMESTAMP);
