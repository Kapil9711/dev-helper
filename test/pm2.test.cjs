/** Exercises PM2 dispatch without running a daemon or managing live processes. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "vh-pm2-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const bin = join(cwd, "bin");
  mkdirSync(bin);
  const script = join(cwd, "runner.cjs");
  writeFileSync(script, `
    const input = require("node:fs").readFileSync(0, "utf8");
    console.log(JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), input, pm2Home: process.env.PM2_HOME }));
    process.exitCode = Number(process.env.VH_PM2_STATUS ?? 0);
  `);
  writeFileSync(join(bin, "pm2"), '#!/bin/sh\nexec "$VH_PM2_NODE" "$VH_PM2_SCRIPT" "$@"\n', { mode: 0o755 });
  const run = (args, env = {}, input = "") => spawnSync(process.execPath, [cli, "pm2", ...args], {
    cwd, input, encoding: "utf8", timeout: 5000,
    env: {
      ...process.env, PATH: bin, PM2_HOME: cwd, VH_PM2_NODE: process.execPath, VH_PM2_SCRIPT: script, ...env,
    },
  });
  return { cwd, run };
}

function output(result, status = 0) {
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stderr);
  assert.equal(result.stderr, "");
  return JSON.parse(result.stdout);
}

test("start preserves app arguments, process options, cwd, environment and stdin", (t) => {
  const { cwd, run } = fixture(t);
  const args = ["start", "./my app.js", "-n", "my app", "-i", "max", "--env", "production", "--only", "api",
    "--watch", "--max-memory-restart", "200M", "--interpreter", "node", "--attach", "--", "--name", "app value", ""];
  assert.deepEqual(output(run(args, {}, "input\n")), { args, cwd, input: "input\n", pm2Home: cwd });
});

test("PM2 forwards controls, inspection, persistence, maintenance, and dashboard commands", (t) => {
  const { run } = fixture(t);
  const cases = [
    ["start", "app.js", "--container", "--node-version", "22", "--fresh", "--dist", "--image-name", "api"],
    ["restart", "api", "-a"], ["gracefulReload", "all"], ["del", "api"], ["scale", "api", "-2"],
    ["sendSignal", "SIGUSR2", "api"], ["send", "0", "a line"], ["list", "--sort", "name:desc", "-m"],
    ["logs", "api", "--lines", "50"], ["save"], ["startup", "launchd"], ["profile:cpu", "5"],
    ["install", "module.tgz", "--tarball", "--safe", "20"], ["set", "module:key", "a value"],
    ["link", "info"], ["deploy", "ecosystem.config.js", "production"], ["trigger", "api", "refresh"],
  ];
  for (const args of cases) assert.deepEqual(output(run(args)).args, args);
});

test("bare noninteractive usage shows native help and native output and failure status are preserved", (t) => {
  const { run } = fixture(t);
  assert.deepEqual(output(run([])).args, ["--help"]);
  assert.deepEqual(output(run(["start"])).args, ["start"]);
  assert.deepEqual(output(run(["jlist"], { VH_PM2_STATUS: "7" }), 7).args, ["jlist"]);
});

test("missing PM2 returns exit code 127 and actionable stderr", (t) => {
  const { cwd, run } = fixture(t);
  const result = run(["list"], { PATH: cwd });
  assert.equal(result.status, 127);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /npm install -g pm2/);
});
