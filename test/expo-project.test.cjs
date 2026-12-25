/** Tests project utility commands through the built CLI and a temporary Expo runner. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { delimiter, join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "vh-expo-project-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, "bin");
  const nested = join(root, "src");
  mkdirSync(bin);
  mkdirSync(nested);
  writeFileSync(join(root, "package.json"), '{"name":"mobile"}');
  const script = join(root, "runner.cjs");
  writeFileSync(script, `
    const [runner, ...args] = process.argv.slice(2);
    console.log(JSON.stringify({ runner, args, cwd: process.cwd(), ci: process.env.CI }));
    process.exitCode = Number(process.env.VH_TEST_STATUS || 0);
  `);
  for (const runner of ["npx", "yarn"]) {
    writeFileSync(join(bin, runner), `#!/bin/sh\nexec "$VH_TEST_NODE" "$VH_TEST_SCRIPT" ${runner} "$@"\n`, { mode: 0o755 });
  }
  const vh = (...args) => spawnSync(process.execPath, [cli, "expo", ...args], {
    cwd: nested, encoding: "utf8", timeout: 5000,
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      CI: undefined,
      VH_TEST_NODE: process.execPath,
      VH_TEST_SCRIPT: script,
      VH_TEST_STATUS: args.includes("whoami") ? "5" : "0",
    },
  });
  return { root, vh };
}

function output(result, status = 0) {
  assert.equal(result.status, status, result.stderr);
  return JSON.parse(result.stdout);
}

test("export forwards all requested flags once with the saved runner and project cwd", (t) => {
  const { root, vh } = fixture(t);
  assert.equal(vh("setup", "--runner", "yarn").status, 0);
  assert.deepEqual(output(vh("export", "-p", "web", "--output-dir", "custom dir",
    "--dev", "--dump-sourcemap", "--source-maps", "-c", "--no-bytecode")), {
    cwd: root, runner: "yarn", args: ["expo", "export", "--platform", "web",
      "--output-dir", "custom dir", "--dev", "--source-maps", "--clear", "--no-bytecode"],
  });
  assert.deepEqual(output(vh("export", "--dump-sourcemap")).args, ["expo", "export", "--source-maps"]);
  assert.deepEqual(output(vh("export")).args, ["expo", "export"]);
});

test("config preserves machine-readable output and forwards view flags", (t) => {
  const { root, vh } = fixture(t);
  const result = vh("config", "-t", "introspect", "--full", "--json");
  assert.equal(result.stderr, "");
  assert.deepEqual(output(result), {
    cwd: root, runner: "npx", args: ["expo", "config", "--type", "introspect", "--full", "--json"],
  });
  assert.deepEqual(output(vh("config")).args, ["expo", "config"]);
});

test("install forwards package specs, applies dev mode and keeps check read-only", (t) => {
  const { vh } = fixture(t);
  assert.deepEqual(output(vh("install", "@scope/pkg@1.0", "file:./local package", "--dev")).args,
    ["expo", "install", "@scope/pkg@1.0", "file:./local package", "--", "-D"]);
  assert.deepEqual(output(vh("install", "--fix")).args, ["expo", "install", "--fix"]);
  assert.deepEqual(output(vh("install")).args, ["expo", "install"]);
  const check = output(vh("install", "expo-camera", "--check"));
  assert.equal(check.ci, "1");
  assert.deepEqual(check.args, ["expo", "install", "--check", "expo-camera"]);
});

test("customize and simple commands delegate directly and preserve runner failure", (t) => {
  const { vh } = fixture(t);
  assert.deepEqual(output(vh("customize", "metro.config.js", "babel.config.js")).args,
    ["expo", "customize", "metro.config.js", "babel.config.js"]);
  for (const command of ["customize", "lint", "login", "logout", "whoami"]) {
    assert.deepEqual(output(vh(command), command === "whoami" ? 5 : 0).args, ["expo", command]);
  }
});

test("invalid flags and conflicting modes fail before starting Expo", (t) => {
  const { vh } = fixture(t);
  for (const args of [
    ["export", "--platform", "desktop"], ["export", "--output-dir"], ["config", "--type", "unknown"],
    ["install", "--fix", "--check"], ["install", "--check", "--dev"], ["install", "--dev"],
  ]) {
    const result = vh(...args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr);
  }
});
