import assert from "node:assert/strict";
import { POST } from "../app/api/contractor/lead-credits/unlock/route";

const flags = [
  "LEAD_CREDITS_ENABLED",
  "LEAD_CREDITS_DATABASE_READY",
  "LEAD_CREDIT_REFUNDS_ENABLED",
  "LEAD_CREDIT_REFUNDS_DATABASE_READY",
  "UNIVERSAL_CREDITS_ENABLED",
  "UNIVERSAL_CREDITS_DATABASE_READY",
  "UNIVERSAL_LEAD_CREDIT_REFUNDS_ENABLED",
  "UNIVERSAL_LEAD_CREDIT_REFUNDS_DATABASE_READY",
] as const;
const originalValues = new Map(
  flags.map((name) => [name, process.env[name]]),
);

async function main() {
  try {
    for (const name of flags) delete process.env[name];
    const response = await POST(
      new Request("http://localhost/api/contractor/lead-credits/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadId: "test-lead", action: "unlock" }),
      }),
    );
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      success: false,
      error: "Lead-credit unlocks are not enabled.",
    });
    console.log("Lead-credit unlock feature-gate tests passed");
  } finally {
    for (const name of flags) {
      const value = originalValues.get(name);
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
