/** Exercises Expo setup through the compiled CLI in separate package roots. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "vh-expo-setup-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const setup = (cwd, ...args) => spawnSync(process.execPath, [cli, "expo", "setup", ...args], {
    cwd,
    encoding: "utf8",
    timeout: 10000,
  });
  return { root, setup };
}

test("Expo setup saves the chosen runner next to the nearest package manifest", (t) => {
  const { root, setup } = fixture(t);
  const app = join(root, "apps", "mobile");
  const cwd = join(app, "src", "screens");
  mkdirSync(cwd, { recursive: true });
  writeFileSync(join(root, "package.json"), '{"name":"workspace"}\n');
  const manifest = '{"name":"mobile","dependencies":{"expo":"*"},"packageManager":"yarn@4.0.0"}\n';
  writeFileSync(join(app, "package.json"), manifest);

  const result = setup(cwd, "--runner", "yarn");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Saved yarn expo run/);
  const path = join(app, ".vh", "expo.json");
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { runner: "yarn" });
  assert.equal(existsSync(join(root, ".vh")), false);
  assert.equal(readFileSync(join(app, "package.json"), "utf8"), manifest);

  writeFileSync(path, '{"runner":"yarn","extra":true}\n');
  assert.equal(setup(app, "--runner", "npx").status, 0);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { runner: "npx", extra: true });
});

test("Expo setup reports missing projects, prompts, and malformed settings without writing", (t) => {
  const { root, setup } = fixture(t);
  const missing = setup(root, "--runner", "npx");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /No package\.json found/);

  writeFileSync(join(root, "package.json"), '{"name":"mobile"}');
  const noTerminal = setup(root);
  assert.equal(noTerminal.status, 1);
  assert.match(noTerminal.stderr, /--runner npx or --runner yarn/);
  assert.notEqual(setup(root, "--runner", "npm").status, 0);
  assert.equal(existsSync(join(root, ".vh")), false);

  mkdirSync(join(root, ".vh"));
  const path = join(root, ".vh", "expo.json");
  writeFileSync(path, "{broken");
  const invalid = setup(root, "--runner", "yarn");
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Invalid JSON/);
  assert.equal(readFileSync(path, "utf8"), "{broken");
});
