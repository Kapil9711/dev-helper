/** Tests Android Emulator discovery and forwarding without starting a virtual device. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "vh-emulator-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const bin = join(cwd, "bin");
  const sdk = join(cwd, "sdk with spaces");
  const legacySdk = join(cwd, "legacy-sdk");
  const empty = join(cwd, "empty");
  const home = join(cwd, "home");
  const defaultSdk = process.platform === "darwin" ? join(home, "Library", "Android", "sdk") : join(home, "Android", "Sdk");
  const directories = [
    [bin, "path"],
    [join(sdk, "emulator"), "sdk"],
    [join(legacySdk, "emulator"), "legacy"],
    [join(defaultSdk, "emulator"), "default"],
  ];
  mkdirSync(empty);
  const script = join(cwd, "runner.cjs");
  writeFileSync(script, `
    const [origin, ...args] = process.argv.slice(2);
    const input = require("node:fs").readFileSync(0, "utf8");
    console.log(JSON.stringify({ origin, args, cwd: process.cwd(), input, avdHome: process.env.ANDROID_AVD_HOME }));
    process.exitCode = Number(process.env.VH_EMULATOR_STATUS ?? 0);
  `);
  for (const [directory, origin] of directories) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "emulator"),
      `#!/bin/sh\nexec "$VH_EMULATOR_NODE" "$VH_EMULATOR_SCRIPT" ${origin} "$@"\n`, { mode: 0o755 });
  }
  writeFileSync(join(bin, "adb"),
    '#!/bin/sh\nexec "$VH_EMULATOR_NODE" "$VH_EMULATOR_SCRIPT" adb "$@"\n', { mode: 0o755 });
  const run = (args, env = {}, input = "") => spawnSync(process.execPath, [cli, "emulator", ...args], {
    cwd, input, encoding: "utf8", timeout: 5000,
    env: {
      ...process.env, PATH: bin, HOME: home, ANDROID_HOME: undefined, ANDROID_SDK_ROOT: undefined,
      ANDROID_AVD_HOME: undefined, VH_EMULATOR_NODE: process.execPath, VH_EMULATOR_SCRIPT: script, ...env,
    },
  });
  return { cwd, run, sdk, legacySdk, empty };
}

function output(result, status = 0) {
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stderr);
  assert.equal(result.stderr, "");
  return JSON.parse(result.stdout);
}

test("native emulator flags, environment, arguments and input pass through", (t) => {
  const { cwd, run } = fixture(t);
  const args = ["-avd", "Pixel QA", "-no-window", "-no-snapshot", "-gpu", "auto", "-port", "5554",
    "-netdelay", "none", "-netspeed", "full", "-qemu", "-append", "console=ttyS0 test=1"];
  const avdHome = join(cwd, "AVD storage");
  assert.deepEqual(output(run(args, { ANDROID_AVD_HOME: avdHome }, "input\n")),
    { origin: "path", args, cwd, input: "input\n", avdHome });
  assert.deepEqual(output(run(["@Pixel_9", "-no-snapshot-load"])).args, ["@Pixel_9", "-no-snapshot-load"]);
  assert.deepEqual(output(run(["-help-all"])).args, ["-help-all"]);
});

test("list is the noninteractive default and command errors retain native exit status", (t) => {
  const { run } = fixture(t);
  assert.deepEqual(output(run([])).args, ["-list-avds"]);
  assert.deepEqual(output(run(["-list-avds"])).args, ["-list-avds"]);
  assert.deepEqual(output(run(["-version"], { VH_EMULATOR_STATUS: "8" }), 8).args, ["-version"]);
});

test("discovery prefers PATH and falls through SDK roots and the platform default", (t) => {
  const { run, sdk, legacySdk, empty } = fixture(t);
  assert.equal(output(run(["-version"], { ANDROID_HOME: sdk })).origin, "path");
  assert.equal(output(run(["-version"], { PATH: empty, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: legacySdk })).origin, "sdk");
  assert.equal(output(run(["-version"], { PATH: empty, ANDROID_HOME: empty, ANDROID_SDK_ROOT: legacySdk })).origin, "legacy");
  assert.equal(output(run(["-version"], { PATH: empty })).origin, "default");
});

test("missing emulator reports how to install it and returns 127", (t) => {
  const { run, empty } = fixture(t);
  const result = run(["-list-avds"], { PATH: empty, HOME: empty });
  assert.equal(result.status, 127);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Install it in SDK Manager/);
});

test("stop sends a targeted ADB console command and returns its exit status", (t) => {
  const { cwd, run, empty } = fixture(t);
  assert.deepEqual(output(run(["stop", "emulator-5556"], { VH_EMULATOR_STATUS: "7", HOME: empty }), 7), {
    origin: "adb", args: ["-s", "emulator-5556", "emu", "kill"], cwd, input: "",
  });
});

test("stop requires an emulator serial in scripts and handles missing ADB", (t) => {
  const { run, empty } = fixture(t);
  for (const args of [["stop"], ["stop", "all"], ["stop", "physical-device"], ["stop", "emulator-5554", "extra"]]) {
    const result = run(args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Usage: vh emulator stop/);
  }
  const missing = run(["stop", "emulator-5554"], { PATH: empty });
  assert.equal(missing.status, 127);
  assert.match(missing.stderr, /Could not find adb/);
});
