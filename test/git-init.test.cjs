/** Exercises Git init through the compiled CLI in isolated directories. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, existsSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");
const hook = resolve(__dirname, "../shell/git-init.sh");

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-init-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args) =>
    spawnSync(command, args, { cwd, encoding: "utf8", timeout: 10000 });
  return {
    cwd,
    init: (...args) => run(process.execPath, [cli, "git", "init", ...args]),
    branch: () => run("git", ["symbolic-ref", "--short", "HEAD"]).stdout.trim(),
    run,
  };
}

for (const [label, args, expected] of [
  ["non-interactive default", [], "main"],
  ["short option", ["-b", "feature/login"], "feature/login"],
  ["long option", ["--initial-branch", "release"], "release"],
  ["literal shell characters", ["-b", "feature/it's-new"], "feature/it's-new"],
]) {
  test(label, (t) => {
    const { init, branch } = fixture(t);
    const result = init(...args);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(branch(), expected);
  });
}

test("Git rejects an invalid initial branch", (t) => {
  const { init } = fixture(t);
  const result = init("-b", "invalid branch");
  assert.equal(result.status, 1);
  assert.match(result.stdout, /invalid (initial )?branch name/i);
});

test("a missing option value fails before initializing Git", (t) => {
  const { init, cwd } = fixture(t);
  const result = init("-b");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /argument missing/i);
  assert.equal(existsSync(join(cwd, ".git")), false);
});

test("reinitializing preserves the existing branch", (t) => {
  const { init, branch } = fixture(t);
  assert.equal(init("-b", "existing").status, 0);
  assert.equal(init("-b", "different").status, 0);
  assert.equal(branch(), "existing");
});

test("the shell hook routes plain init and forwards other Git commands", (t) => {
  const { run, branch, cwd } = fixture(t);
  const shim = join(cwd, "vh");
  writeFileSync(shim, '#!/bin/sh\nexec "$VH_TEST_NODE" "$VH_TEST_CLI" "$@"\n', {
    mode: 0o755,
  });
  const result = run("bash", ["-c", `
    export PATH="$PWD:$PATH" VH_TEST_NODE="$2" VH_TEST_CLI="$3"
    . "$1"
    git --version && git init
  `, "bash", hook, process.execPath, cli]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^git version /);
  assert.equal(branch(), "main");
});
