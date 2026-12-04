const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const stop = new Error("stop before database access");

function runScript(name, value, overrides = {}) {
  const calls = [];
  const messages = [];
  const context = {
    require: overrides.require || (() => ({
      PrismaClient: class {
        constructor(options) {
          calls.push(options);
          throw stop;
        }
      },
    })),
    process: {
      env: {
        ...(value === undefined ? {} : { PRODUCTION_DATABASE_URL: value }),
        ...overrides.env,
      },
      exit(code) {
        throw new Error(`exit ${code}`);
      },
    },
    console: {
      log: (...args) => messages.push(args.join(" ")),
      error: (...args) => messages.push(args.join(" ")),
    },
  };
  const source = fs.readFileSync(path.join(root, name), "utf8");
  return { execute: () => vm.runInNewContext(source, context), calls, messages };
}

for (const name of ["seed-production.js", "seed-toronto-production.js"]) {
  test(`${name} requires an explicit database URL before connecting`, () => {
    for (const value of [undefined, "  "]) {
      const run = runScript(name, value);
      assert.throws(run.execute, /exit 1/);
      assert.equal(run.calls.length, 0);
      assert.match(run.messages.join("\n"), /PRODUCTION_DATABASE_URL/);
    }

    const url = "postgresql://test:test@localhost/test";
    const unconfirmed = runScript(name, url);
    assert.throws(unconfirmed.execute, /exit 1/);
    assert.equal(unconfirmed.calls.length, 0);

    const run = runScript(name, url, { env: { CONFIRM_PRODUCTION_SEED: "yes" } });
    assert.throws(run.execute, (error) => error === stop);
    assert.equal(run.calls[0].datasources.db.url, url);
  });
}

test("Vercel helper requires a URL and passes it through stdin without logging it", () => {
  const calls = [];
  const mockedRequire = (name) => {
    assert.equal(name, "child_process");
    return { execSync: (command, options) => calls.push({ command, options }) };
  };
  const missing = runScript("set-db-url.js", undefined, { require: mockedRequire });
  assert.throws(missing.execute, /exit 1/);
  assert.equal(calls.length, 0);

  const url = "postgresql://test:test@localhost/test";
  const unconfirmed = runScript("set-db-url.js", url, { require: mockedRequire });
  assert.throws(unconfirmed.execute, /exit 1/);
  assert.equal(calls.length, 0);

  const run = runScript("set-db-url.js", url, {
    require: mockedRequire,
    env: { CONFIRM_PRODUCTION_DATABASE_UPDATE: "yes" },
  });
  run.execute();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.input, url);
  assert.ok(!calls.some(({ command }) => command.includes(url)));
  assert.ok(!run.messages.join("\n").includes(url));
});
