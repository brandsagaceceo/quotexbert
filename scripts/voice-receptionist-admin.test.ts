import assert from "node:assert/strict";

Object.assign(globalThis, { React: require("react") });
const moduleConstructor = require("node:module").Module as new (id: string) => NodeModule;
function mock(name: string, exports: object) {
  const filename = require.resolve(name);
  const module = new moduleConstructor(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
}

let admin = false;
mock("@/lib/seo/admin-auth", {
  resolveSeoAdmin: async () => admin ? { id: "admin" } : null,
});
mock("next/navigation", {
  redirect: (url: string) => { throw new Error(`redirect:${url}`); },
  notFound: () => { throw new Error("not-found"); },
});
const { default: page } = require("../app/admin/voice-receptionist/page") as {
  default: () => Promise<unknown>;
};

async function main() {
  const originalEnvironment = process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV = "preview";
    await assert.rejects(page(), /redirect:\//);
    admin = true;
    assert.ok(await page());
    process.env.VERCEL_ENV = "production";
    await assert.rejects(page(), /not-found/);
    console.log("Voice receptionist administrator access and production gate test passed.");
  } finally {
    if (originalEnvironment === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalEnvironment;
  }
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
