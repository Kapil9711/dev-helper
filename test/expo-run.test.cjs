/** Exercises VH's native Expo CLI routes with temporary projects and tool shims. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { delimiter, join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "vh-expo-run-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, "bin");
  const cwd = join(root, "src");
  mkdirSync(bin);
  mkdirSync(cwd);
  writeFileSync(join(root, "package.json"), '{"name":"mobile"}');
  const runnerScript = join(root, "runner.cjs");
  writeFileSync(runnerScript, `
    const { XCODE_XCCONFIG_FILE, JAVA_TOOL_OPTIONS } = process.env;
    console.log(JSON.stringify({
      runner: process.argv[2],
      args: process.argv.slice(3),
      cwd: process.cwd(),
      xcconfig: XCODE_XCCONFIG_FILE,
      javaOptions: JAVA_TOOL_OPTIONS,
    }));
    process.exitCode = Number(process.env.VH_EXPO_TEST_STATUS || 0);
  `);
  for (const runner of ["npx", "yarn"]) {
    writeFileSync(join(bin, runner), `#!/bin/sh\nexec "$VH_TEST_NODE" "$VH_TEST_RUNNER" ${runner} "$@"\n`, { mode: 0o755 });
  }
  writeFileSync(join(bin, "adb"), `#!/bin/sh
if [ "$VH_EXPO_TEST_ADB_FAIL" ]; then exit 1; fi
case "$*" in
  "get-serialno"|"-s emulator-5554 get-serialno") echo emulator-5554 ;;
  "-s emulator-5554 shell getprop ro.product.cpu.abi") echo arm64-v8a ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });

  const vh = (args, env = {}) => spawnSync(process.execPath, [cli, "expo", ...args], {
    cwd, encoding: "utf8", timeout: 5000,
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      ANDROID_HOME: "", ANDROID_SDK_ROOT: "",
      XCODE_XCCONFIG_FILE: undefined, JAVA_TOOL_OPTIONS: undefined,
      VH_TEST_NODE: process.execPath, VH_TEST_RUNNER: runnerScript,
      ...env,
    },
  });
  return { root, vh };
}

function output(result) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("Android runs from the project root using the saved runner and requested flags", (t) => {
  const { root, vh } = fixture(t);
  assert.equal(vh(["setup", "--runner", "yarn"]).status, 0);
  assert.deepEqual(output(vh([
    "run:android", "--variant", "release", "-d", "emulator-5554", "-p", "65535",
    "-o", "my builds", "--no-build-cache", "--no-install", "--no-bundler",
  ])), {
    cwd: root, runner: "yarn",
    args: ["expo", "run:android", "--variant", "release", "--port", "65535",
      "--output", "my builds", "--device", "emulator-5554", "--no-build-cache", "--no-install", "--no-bundler"],
  });
});

test("iOS translates the simulator alias and applies xcconfig locally", (t) => {
  const { root, vh } = fixture(t);
  assert.deepEqual(output(vh([
    "run:ios", "--configuration", "Release", "--simulator", "iPhone 16",
    "--scheme", "My App", "--xcconfig", "ios/Local Build.xcconfig", "--no-install",
    "--no-build-cache", "--no-bundler",
  ])), {
    cwd: root, runner: "npx", xcconfig: join(root, "ios", "Local Build.xcconfig"),
    args: ["expo", "run:ios", "--configuration", "Release", "--device", "iPhone 16",
      "--scheme", "My App", "--no-build-cache", "--no-install", "--no-bundler"],
  });
});

test("bare commands, unnamed device pickers, and prebuilt paths retain native behavior", (t) => {
  const { vh } = fixture(t);
  assert.deepEqual(output(vh(["run:ios"])).args, ["expo", "run:ios"]);
  assert.deepEqual(output(vh(["run:android"])).args, ["expo", "run:android"]);
  assert.deepEqual(output(vh(["run:ios", "--simulator", "--binary", "My App.app"])).args,
    ["expo", "run:ios", "--device", "--binary", "My App.app"]);
  assert.deepEqual(output(vh(["run:android", "-d", "--binary", "./App.apk"])).args,
    ["expo", "run:android", "--binary", "./App.apk", "--device"]);
});

test("active arch uses the detected ABI and targets the same Android device", (t) => {
  const { vh } = fixture(t);
  for (const device of [[], ["-d"], ["-d", "emulator-5554"]]) {
    const run = output(vh(["run:android", "--active-arch-only", ...device], { JAVA_TOOL_OPTIONS: "-Xmx2g" }));
    assert.equal(run.javaOptions, "-Xmx2g -Dorg.gradle.project.reactNativeArchitectures=arm64-v8a");
    assert.deepEqual(run.args, ["expo", "run:android", "--device", "emulator-5554"]);
  }
});

test("invalid options and ADB failures never launch Expo, and Expo exit codes propagate", (t) => {
  const { vh } = fixture(t);
  const cases = [
    [["run:android", "-p", "65536"], /port from 0 to 65535/],
    [["run:android", "--variant"], /argument missing/],
    [["run:ios", "--scheme="], /Enter a value/],
    [["run:ios", "--simulator", "-d"], /Choose either/],
    [["run:android", "--binary", "app.AAB"], /Use an installable APK/],
    [["run:ios", "--binary", "app.app", "--xcconfig", "local.xcconfig"], /skips compilation/],
    [["run:android", "--active-arch-only", "--binary", "app.apk"], /skips compilation/],
    [["run:android", "--active-arch-only"], /Could not read the Android device ABI/, { VH_EXPO_TEST_ADB_FAIL: "1" }],
  ];
  for (const [args, expected, env] of cases) {
    const result = vh(args, env);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, expected);
  }
  assert.equal(vh(["run:android"], { VH_EXPO_TEST_STATUS: "5" }).status, 5);
});
