/** Verifies Expo runner selection and Metro argument forwarding without starting a server. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { delimiter, join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "vh-expo-start-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "mobile");
  const nested = join(cwd, "src");
  const bin = join(root, "bin");
  const emptyPath = join(root, "empty-path");
  mkdirSync(nested, { recursive: true });
  mkdirSync(bin);
  mkdirSync(emptyPath);
  writeFileSync(join(cwd, "package.json"), '{"name":"mobile","dependencies":{"expo":"*"}}\n');

  const script = join(root, "runner.cjs");
  writeFileSync(script, `
    const input = require("node:fs").readFileSync(0, "utf8");
    console.log(JSON.stringify({
      runner: process.argv[2], args: process.argv.slice(3), cwd: process.cwd(), input,
    }));
    if (process.env.VH_EXPO_TEST_FAILURE) {
      console.error("Expo runner failed");
      process.exitCode = 5;
    }
  `);
  for (const runner of ["npx", "yarn"]) {
    writeFileSync(join(bin, runner), `#!/bin/sh\nexec "$VH_EXPO_TEST_NODE" "$VH_EXPO_TEST_SCRIPT" ${runner} "$@"\n`, { mode: 0o755 });
  }

  const vh = (args, { input = "", env = {} } = {}) => spawnSync(process.execPath, [cli, "expo", ...args], {
    cwd: nested,
    encoding: "utf8",
    input,
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      VH_EXPO_TEST_NODE: process.execPath,
      VH_EXPO_TEST_SCRIPT: script,
      ...env,
    },
    timeout: 5000,
  });
  return { cwd, emptyPath, vh };
}

test("start forwards Expo options from the package root using the saved runner", (t) => {
  const { cwd, vh } = fixture(t);
  const setup = vh(["setup", "--runner", "yarn"]);
  assert.equal(setup.status, 0, setup.stderr);

  const result = vh([
    "start", "--go", "-c", "-p", "0", "--host", "localhost", "--offline",
    "--https", "--minify", "--max-workers", "2", "--ios", "--android", "--web",
  ], { input: "r\n" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    runner: "yarn",
    cwd: realpathSync(cwd),
    input: "r\n",
    args: [
      "expo", "start", "--go", "--clear", "--offline", "--https", "--minify",
      "--ios", "--android", "--web", "--port", "0", "--host", "localhost", "--max-workers", "2",
    ],
  });
});

test("bare Expo and direct start pick a project runner without requiring setup", (t) => {
  const { cwd, vh } = fixture(t);
  const bare = vh([]);
  assert.equal(bare.status, 0, bare.stderr);
  assert.deepEqual(JSON.parse(bare.stdout), {
    runner: "npx", args: ["expo", "start"], cwd: realpathSync(cwd), input: "",
  });
  assert.equal(existsSync(join(cwd, ".vh")), false);

  writeFileSync(join(cwd, "package.json"), '{"name":"mobile","packageManager":"yarn@4.0.0"}\n');
  const launch = vh(["start", "--dev-client", "--host", "tunnel"]);
  assert.equal(launch.status, 0, launch.stderr);
  assert.equal(JSON.parse(launch.stdout).runner, "yarn");
  assert.deepEqual(JSON.parse(launch.stdout).args, ["expo", "start", "--dev-client", "--host", "tunnel"]);
});

test("invalid options fail before launching and Expo failures keep their exit status", (t) => {
  const { emptyPath, vh } = fixture(t);
  for (const [args, error] of [
    [["--dev-client", "--go"], /Choose either/],
    [["--offline", "--host", "tunnel"], /requires a network connection/],
    [["--port", "65536"], /port from 0 to 65535/],
    [["--max-workers", "0"], /positive whole number/],
    [["--host", "unknown"], /Allowed choices/],
  ]) {
    const result = vh(["start", ...args]);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, error);
  }

  const failed = vh(["start"], { env: { VH_EXPO_TEST_FAILURE: "1" } });
  assert.equal(failed.status, 5);
  assert.match(failed.stderr, /Expo runner failed/);

  const missing = vh(["start"], { env: { PATH: emptyPath } });
  assert.equal(missing.status, 127);
  assert.match(missing.stderr, /Could not find npx on PATH/);
});
