/** Verifies EAS and companion dispatch without signing in or modifying remote projects. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "vh-eas-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const bin = join(cwd, "bin");
  mkdirSync(bin);
  const script = join(cwd, "runner.cjs");
  writeFileSync(script, `
    const input = require("node:fs").readFileSync(0, "utf8");
    console.log(JSON.stringify({
      executable: process.argv[2], args: process.argv.slice(3), cwd: process.cwd(), input,
      tokenPresent: process.env.EXPO_TOKEN === "fixture-only",
    }));
    process.exitCode = Number(process.env.VH_EAS_TEST_STATUS ?? 0);
  `);
  for (const executable of ["eas", "npx"]) {
    writeFileSync(join(bin, executable),
      `#!/bin/sh\nexec "$VH_EAS_TEST_NODE" "$VH_EAS_TEST_SCRIPT" ${executable} "$@"\n`, { mode: 0o755 });
  }
  const run = (args, env = {}, input = "") => spawnSync(process.execPath, [cli, ...args], {
    cwd, input, encoding: "utf8", timeout: 5000,
    env: {
      ...process.env, PATH: bin, EXPO_TOKEN: undefined,
      VH_EAS_TEST_NODE: process.execPath, VH_EAS_TEST_SCRIPT: script, ...env,
    },
  });
  return { cwd, run };
}

function output(result, status = 0) {
  assert.equal(result.status, status, result.stderr);
  assert.equal(result.stderr, "");
  return JSON.parse(result.stdout);
}

test("EAS routes preserve arguments, working directory, JSON, stdin, and authentication environment", (t) => {
  const { cwd, run } = fixture(t);
  const args = ["update", "--channel", "staging", "-m", "QA build", "--platform=ios",
    "--environment", "preview", "--private-key-path", "./my key.pem", "--json", "--non-interactive", "--", "-b"];
  for (const prefix of [["eas"], ["git", "eas"]]) {
    assert.deepEqual(output(run([...prefix, ...args], { EXPO_TOKEN: "fixture-only" }, "hello\n")), {
      executable: "eas", args, cwd, input: "hello\n", tokenPresent: true,
    });
  }
});

test("EAS forwards account, build, submit, routing and project operations", (t) => {
  const { run } = fixture(t);
  const commands = [
    ["login", "--device", "--non-interactive"], ["account:login", "-s"], ["account:logout"],
    ["account:view", "--json"], ["account:usage", "my-team", "--non-interactive", "--json"],
    ["build", "-p", "all", "-e", "preview", "--local", "--clear-cache", "--no-wait", "--json"],
    ["build:view", "build-id"], ["build:list"], ["build:cancel"], ["build:delete"],
    ["build:download"], ["build:resign"], ["build:inspect"],
    ["submit", "-p", "ios", "-e", "production", "--path", "my app.ipa"],
    ["channel:list"], ["branch:list"], ["update:roll-back-to-embedded", "--branch", "preview"],
    ["credentials"], ["env:create"], ["env:list"], ["env:update"], ["env:delete"], ["env:pull"],
    ["metadata:push"], ["metadata:pull"], ["init"], ["project:info"],
  ];
  for (const args of commands) assert.deepEqual(output(run(["eas", ...args])).args, args);
});

test("VH aliases map to their documented native commands", (t) => {
  const { run } = fixture(t);
  for (const [args, expected] of [
    [["configure", "-p", "android"], ["build:configure", "-p", "android"]],
    [["metadata:generate", "-e", "production"], ["metadata:pull", "-e", "production"]],
    [["login", "-b"], ["login", "--no-browser"]],
    [["account:login", "-b", "--", "-b"], ["account:login", "--no-browser", "--", "-b"]],
  ]) assert.deepEqual(output(run(["git", "eas", ...args])).args, expected);
});

test("Expo companion aliases call npx with the original tool arguments", (t) => {
  const { run } = fixture(t);
  for (const [invocation, args] of [
    [["expo", "doctor"], ["expo-doctor"]],
    [["eas", "expo-doctor", "--help"], ["expo-doctor", "--help"]],
    [["expo", "modules", "typegen", "-o", "./types here", "--check", "--scanner", "ios"],
      ["expo-modules", "typegen", "-o", "./types here", "--check", "--scanner", "ios"]],
    [["git", "eas", "modules", "swift:check", "--symbol", "App.greet", "--json", "--fix"],
      ["expo-modules", "swift:check", "--symbol", "App.greet", "--json", "--fix"]],
  ]) {
    const result = output(run(invocation));
    assert.equal(result.executable, "npx");
    assert.deepEqual(result.args, args);
  }
});

test("bare noninteractive EAS prints native help and launcher failures propagate", (t) => {
  const { run, cwd } = fixture(t);
  assert.deepEqual(output(run(["eas"])).args, ["--help"]);
  assert.deepEqual(output(run(["git", "eas", "whoami"], { VH_EAS_TEST_STATUS: "8" }), 8).args, ["whoami"]);
  for (const [command, executable] of [[["eas", "whoami"], "eas"], [["expo", "doctor"], "npx"]]) {
    const missing = run(command, { PATH: cwd, EXPO_TOKEN: "fixture-only" });
    assert.equal(missing.status, 127);
    assert.equal(missing.stdout, "");
    assert.match(missing.stderr, new RegExp(`Could not find ${executable}`));
    assert.doesNotMatch(missing.stderr, /fixture-only/);
  }
});
