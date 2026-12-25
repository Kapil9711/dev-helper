/** Compares the compiled CLI's diff output with native Git. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-diff-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));

  const run = (command, args) => spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null" },
    timeout: 10000,
  });
  const git = (...args) => {
    const result = run("git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };

  git("init", "-q", "-b", "main");
  const path = join(cwd, "notes.txt");
  writeFileSync(path, "initial text\n");
  git("add", "notes.txt");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "initial");
  return { git, path, diff: (...flags) => run(process.execPath, [cli, "git", "diff", ...flags]) };
}

test("diff supports aliases, revisions, and combined display flags", (t) => {
  const { git, path, diff } = fixture(t);
  writeFileSync(path, "staged text\n");
  git("add", "notes.txt");
  writeFileSync(path, "working tree text  \n");

  for (const args of [
    [],
    ["--staged"],
    ["--cached", "--word-diff"],
    ["HEAD", "--stat"],
    ["HEAD", "--stat", "--word-diff"],
  ]) {
    const result = diff(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, git("diff", ...args));
  }
});

test("a clean working tree produces no diff output", (t) => {
  const result = fixture(t).diff();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
});

test("invalid revisions report an error and a failing exit status", (t) => {
  const result = fixture(t).diff("missing-revision");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /bad revision/);
});

test("JSON mode captures the patch with its trailing whitespace", (t) => {
  const { path, diff } = fixture(t);
  writeFileSync(path, "changed text  \n");
  const result = diff("--json");
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes("+changed text  \\n"));
});
