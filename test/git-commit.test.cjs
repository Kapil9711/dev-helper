/** Exercises the built commit command with a temporary Git repository. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

test("commit handles literal messages, auto-staging, amend, empty commits, and signer errors", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-commit-"));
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
    return result.stdout.trim();
  };
  const commit = (...args) => run(process.execPath, [cli, "git", "commit", ...args]);
  const verify = (args, subject) => {
    const result = commit(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(git("log", "-1", "--format=%s"), subject);
  };

  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  writeFileSync(join(cwd, "tracked.txt"), "first\n");
  git("add", ".");
  verify(["-m", "It's a literal message"], "It's a literal message");

  writeFileSync(join(cwd, "tracked.txt"), "second\n");
  writeFileSync(join(cwd, "untracked.txt"), "new\n");
  verify(["-am", "Tracked updates"], "Tracked updates");
  assert.match(git("status", "--short"), /\?\? untracked\.txt/);
  assert.equal(git("show", "HEAD:tracked.txt"), "second");

  verify(["--amend", "-m", "Replacement"], "Replacement");
  assert.equal(git("rev-list", "--count", "HEAD"), "2");
  writeFileSync(join(cwd, "tracked.txt"), "third\n");
  git("add", "tracked.txt");
  verify(["--amend"], "Replacement");
  assert.equal(git("show", "HEAD:tracked.txt"), "third");

  const tree = git("rev-parse", "HEAD^{tree}");
  verify(["--allow-empty", "Empty marker", "--json"], "Empty marker");
  assert.equal(git("rev-parse", "HEAD^{tree}"), tree);
  assert.notEqual(commit("-m", "No changes").status, 0);
  assert.match(commit().stderr, /message is required/i);

  git("config", "gpg.program", "false");
  const head = git("rev-parse", "HEAD");
  const signing = commit("-S", "--allow-empty", "-m", "Signed marker");
  assert.notEqual(signing.status, 0);
  assert.match(signing.stderr, /sign/i);
  assert.equal(git("rev-parse", "HEAD"), head);
});

test("stage-all commits repository-wide changes from a subdirectory and respects ignore rules", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-commit-all-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args, directory = cwd) => spawnSync(command, args, {
    cwd: directory,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null" },
    timeout: 10000,
  });
  const git = (...args) => {
    const result = run("git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const commit = (...args) => run(process.execPath, [cli, "git", "commit", "--stage-all", ...args], join(cwd, "nested"));

  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  mkdirSync(join(cwd, "nested"));
  writeFileSync(join(cwd, ".gitignore"), "ignored.txt\n");
  writeFileSync(join(cwd, "tracked.txt"), "before\n");
  writeFileSync(join(cwd, "deleted.txt"), "remove me\n");
  git("add", ".");
  git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD");

  writeFileSync(join(cwd, "tracked.txt"), "after\n");
  writeFileSync(join(cwd, "nested", "new.txt"), "nested new file\n");
  writeFileSync(join(cwd, "root-new.txt"), "root new file\n");
  writeFileSync(join(cwd, "ignored.txt"), "ignored\n");
  rmSync(join(cwd, "deleted.txt"));

  assert.equal(commit("-m", " ").status, 1);
  assert.equal(git("diff", "--cached", "--name-only"), "");

  const lock = join(cwd, ".git", "index.lock");
  writeFileSync(lock, "");
  const failedStage = commit("--json", "-m", "Must not commit");
  assert.equal(failedStage.status, 1);
  assert.match(failedStage.stdout, /index\.lock/);
  assert.equal(git("rev-parse", "HEAD"), base);
  rmSync(lock);

  git("config", "gpg.program", "false");
  assert.notEqual(commit("-S", "-m", "Must not commit").status, 0);
  assert.equal(git("rev-parse", "HEAD"), base);
  assert.deepEqual(git("diff", "--cached", "--name-only").split("\n"), [
    "deleted.txt", "nested/new.txt", "root-new.txt", "tracked.txt",
  ]);

  const committed = commit("--json", "-m", "Save workspace changes");
  assert.equal(committed.status, 0, committed.stdout + committed.stderr);
  assert.equal(git("log", "-1", "--format=%s"), "Save workspace changes");
  assert.equal(git("show", "HEAD:tracked.txt"), "after");
  assert.equal(git("show", "HEAD:root-new.txt"), "root new file");
  assert.deepEqual(git("ls-tree", "-r", "--name-only", "HEAD").split("\n"), [
    ".gitignore", "nested/new.txt", "root-new.txt", "tracked.txt",
  ]);
  assert.equal(git("status", "--short"), "");
});
