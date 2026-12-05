import assert from "node:assert/strict";
import { prisma } from "../lib/prisma";

export async function assertIsolatedTestDatabase() {
  let url: URL;
  try {
    url = new URL(process.env.DATABASE_URL ?? "");
  } catch {
    throw new Error("A guarded local test database URL is required.");
  }
  const marker = process.env.QX_LOCAL_TEST_MARKER;
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55439");
  assert.equal(url.username, "qx_local_test");
  assert.equal(url.pathname, "/qx_isolated_test");
  assert.match(marker ?? "", /^[0-9a-f]{32}$/);
  const identity = await prisma.$queryRaw<Array<{ identity: string }>>`
    SELECT identity FROM qx_local_guard.identity
  `;
  assert.equal(identity.length, 1);
  assert.equal(identity[0]?.identity, marker);
}
