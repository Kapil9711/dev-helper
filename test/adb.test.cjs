/** Checks native ADB dispatch and binary output without operating on a device. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "vh-adb-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const bin = join(cwd, "bin");
  mkdirSync(bin);
  const script = join(cwd, "runner.cjs");
  writeFileSync(script, `
    const { ANDROID_SERIAL, ADB_TRACE, ADB_MDNS_AUTO_CONNECT, ADB_USB_LEGACY } = process.env;
    if (process.env.VH_ADB_BINARY) {
      process.stdout.write(Buffer.from([0, 255, 13, 10, 128]));
      process.stderr.write("adb diagnostic\\n");
    } else {
      const input = require("node:fs").readFileSync(0, "utf8");
      console.log(JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), input,
        env: { ANDROID_SERIAL, ADB_TRACE, ADB_MDNS_AUTO_CONNECT, ADB_USB_LEGACY } }));
    }
    process.exitCode = Number(process.env.VH_ADB_STATUS ?? 0);
  `);
  writeFileSync(join(bin, "adb"), '#!/bin/sh\nexec "$VH_ADB_NODE" "$VH_ADB_SCRIPT" "$@"\n', { mode: 0o755 });
  const run = (args, { env, input, encoding = "utf8" } = {}) =>
    spawnSync(process.execPath, [cli, "adb", ...args], {
      cwd, input, encoding, timeout: 5000,
      env: {
        ...process.env, PATH: bin, ANDROID_SERIAL: undefined, ADB_TRACE: undefined,
        ADB_MDNS_AUTO_CONNECT: undefined, ADB_USB_LEGACY: undefined,
        VH_ADB_NODE: process.execPath, VH_ADB_SCRIPT: script, ...env,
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

test("ADB forwards global target flags and leaves arguments, stdin and environment intact", (t) => {
  const { cwd, run } = fixture(t);
  const env = { ANDROID_SERIAL: "default-device", ADB_TRACE: "usb:v", ADB_MDNS_AUTO_CONNECT: "0", ADB_USB_LEGACY: "1" };
  const args = ["-s", "emulator-5554", "shell", "am", "start", "--es", "label", "'a b'", "--", "-d"];
  assert.deepEqual(output(run(args, { env, input: "data\n" })), { cwd, args, input: "data\n", env });
});

test("ADB forwards command groups and version-specific arguments without interpretation", (t) => {
  const { run } = fixture(t);
  for (const args of [
    ["devices", "-l"], ["start-server"], ["kill-server"], ["server-status"],
    ["connect", "[::1]:5555"], ["disconnect"], ["pair", "--qr"], ["mdns", "enable-code"],
    ["-d", "wait-for-usb-device"], ["-e", "install", "-d", "-t", "-g", "./my app.apk"],
    ["install-multiple", "base.apk", "split.apk"], ["install-multi-package", "a.apk", "b.apk"],
    ["uninstall", "-k", "com.example.app"], ["push", "local file", "/remote file"], ["pull", "/remote file"],
    ["sync", "system_dlkm"], ["forward", "tcp:0", "tcp:8081"], ["reverse", "--remove-all"],
    ["logcat", "-d", "-v", "threadtime"], ["bugreport", "report.zip"], ["get-devpath"],
    ["reboot", "recovery"], ["sideload", "update.zip"], ["root"], ["remount"], ["backup", "-all"],
  ]) assert.deepEqual(output(run(args)).args, args);
});

test("exec-out streams binary stdout, diagnostics, and native failure code", (t) => {
  const { run } = fixture(t);
  const result = run(["exec-out", "screencap", "-p"], {
    encoding: "buffer", env: { VH_ADB_BINARY: "1", VH_ADB_STATUS: "9" },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 9);
  assert.deepEqual(result.stdout, Buffer.from([0, 255, 13, 10, 128]));
  assert.equal(result.stderr.toString(), "adb diagnostic\n");
});

test("bare noninteractive ADB displays native help and missing binaries fail cleanly", (t) => {
  const { cwd, run } = fixture(t);
  assert.deepEqual(output(run([])).args, ["help"]);
  const missing = run(["devices"], { env: { PATH: cwd } });
  assert.equal(missing.status, 127);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /Android SDK Platform Tools/);
});
