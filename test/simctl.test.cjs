/** Verifies simctl argument forwarding without changing a real simulator. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "vh-simctl-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const bin = join(cwd, "bin");
  mkdirSync(bin);
  const script = join(cwd, "runner.cjs");
  writeFileSync(script, `
    const fs = require("node:fs");
    const args = process.argv.slice(2);
    if (args[1] === "pbpaste") {
      process.stdout.write(Buffer.from([0, 255, 13, 10, 128]));
      process.stderr.write("simctl diagnostic\\n");
    } else {
      const input = fs.readFileSync(0).toString("hex");
      const { DEVELOPER_DIR, SIMCTL_CHILD_API_ENV } = process.env;
      console.log(JSON.stringify({ cwd: process.cwd(), args, input, DEVELOPER_DIR, SIMCTL_CHILD_API_ENV }));
    }
    process.exitCode = Number(process.env.VH_SIMCTL_STATUS ?? 0);
  `);
  writeFileSync(join(bin, "xcrun"), '#!/bin/sh\nexec "$VH_SIMCTL_NODE" "$VH_SIMCTL_SCRIPT" "$@"\n', { mode: 0o755 });
  const run = (args, { env, input, encoding = "utf8" } = {}) =>
    spawnSync(process.execPath, [cli, "simctl", ...args], {
      cwd, input, encoding, timeout: 5000,
      env: {
        ...process.env, PATH: bin, DEVELOPER_DIR: undefined, SIMCTL_CHILD_API_ENV: undefined,
        VH_SIMCTL_NODE: process.execPath, VH_SIMCTL_SCRIPT: script, ...env,
      },
    });
  return { cwd, run };
}

function output(result) {
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  return JSON.parse(result.stdout);
}

test("simctl preserves native command families, values, options and separators", (t) => {
  const { cwd, run } = fixture(t);
  for (const args of [
    ["list", "devices", "available", "--json"], ["list", "-j", "runtimes"], ["list", "devicetypes"],
    ["boot", "iPhone 17"], ["bootstatus", "iPhone 17", "-bd"], ["shutdown", "all"],
    ["create", "QA Phone", "iPhone 17", "iOS 26.0"], ["clone", "QA Phone", "Copy"],
    ["rename", "Copy", "Copy 2"], ["erase", "all"], ["delete", "unavailable"],
    ["install", "booted", "./build/My App.app"], ["uninstall", "booted", "com.example.app"],
    ["terminate", "booted", "com.example.app"], ["get_app_container", "booted", "com.example.app", "data"],
    ["appinfo", "booted", "com.example.app"], ["spawn", "booted", "log", "stream", "--level=debug", "--predicate", 'process == "MyApp"'],
    ["spawn", "booted", "log", "show", "--last", "5m"], ["logdump", "booted"], ["diagnose"],
    ["getenv", "booted", "FOO"], ["setenv", "booted", "FOO", "a b"], ["addmedia", "booted", "my image.png"],
    ["openurl", "booted", "myapp://screen?one=1&two=2"], ["push", "booted", "com.example.app", "payload.apns"],
    ["status_bar", "booted", "override", "--time", "9:41", "--batteryLevel", "100"],
    ["ui", "booted", "appearance", "dark"], ["location", "booted", "set", "37.334,-122.009"],
    ["privacy", "booted", "grant", "photos", "com.example.app"],
    ["io", "booted", "screenshot", "--type=jpeg", "--display=external", "--mask=black", "out.jpg"],
    ["io", "booted", "recordVideo", "--codec=hevc", "--force", "out.mov"],
  ]) assert.deepEqual(output(run(args)), { cwd, args: ["simctl", ...args], input: "" });
});

test("simctl preserves Xcode selection, launch environment, and piped input", (t) => {
  const { cwd, run } = fixture(t);
  const args = ["launch", "--console", "--terminate-running-process", "booted", "com.example.app", "--", "--test", ""];
  const env = { DEVELOPER_DIR: "/tmp/Xcode Preview.app", SIMCTL_CHILD_API_ENV: "staging" };
  assert.deepEqual(output(run(args, { env })), { cwd, args: ["simctl", ...args], input: "", ...env });
  const input = Buffer.from([0, 255, 0, 10]);
  assert.equal(output(run(["pbcopy", "booted"], { input })).input, input.toString("hex"));
});

test("native raw output, stderr and failure status pass through", (t) => {
  const { run } = fixture(t);
  const result = run(["pbpaste", "booted"], { encoding: "buffer", env: { VH_SIMCTL_STATUS: "9" } });
  assert.ifError(result.error);
  assert.equal(result.status, 9);
  assert.deepEqual(result.stdout, Buffer.from([0, 255, 13, 10, 128]));
  assert.equal(result.stderr.toString(), "simctl diagnostic\n");
});

test("bare noninteractive invocation displays help and missing xcrun returns 127", (t) => {
  const { cwd, run } = fixture(t);
  assert.deepEqual(output(run([])).args, ["simctl", "help"]);
  const missing = run(["list"], { env: { PATH: cwd } });
  assert.equal(missing.status, 127);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /requires Xcode/);
});
