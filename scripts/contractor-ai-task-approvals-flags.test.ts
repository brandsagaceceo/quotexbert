import assert from "node:assert/strict";
import {
  isContractorAiTaskApprovalsDatabaseReady,
  isContractorAiTaskApprovalsEnabled,
} from "../lib/contractor-ai-task-approvals/flags";

const enabledName = "CONTRACTOR_AI_TASK_APPROVALS_ENABLED";
const databaseReadyName = "CONTRACTOR_AI_TASK_APPROVALS_DATABASE_READY";
const originalEnabled = process.env[enabledName];
const originalDatabaseReady = process.env[databaseReadyName];

try {
  delete process.env[enabledName];
  delete process.env[databaseReadyName];
  assert.equal(isContractorAiTaskApprovalsEnabled(), false);
  assert.equal(isContractorAiTaskApprovalsDatabaseReady(), false);
  process.env[enabledName] = "true";
  process.env[databaseReadyName] = "true";
  assert.equal(isContractorAiTaskApprovalsEnabled(), true);
  assert.equal(isContractorAiTaskApprovalsDatabaseReady(), true);
} finally {
  if (originalEnabled === undefined) delete process.env[enabledName];
  else process.env[enabledName] = originalEnabled;
  if (originalDatabaseReady === undefined) {
    delete process.env[databaseReadyName];
  } else {
    process.env[databaseReadyName] = originalDatabaseReady;
  }
}

console.log("Contractor AI task approval gate tests passed");
