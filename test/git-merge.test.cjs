/** Exercises merge modes and conflict recovery in isolated repositories. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-merge-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args) => spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      LC_ALL: "C",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_MERGE_AUTOEDIT: "no",
    },
    timeout: 10000,
  });
  const git = (...args) => {
    const result = run("git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const write = (text) => writeFileSync(join(cwd, "notes.txt"), text + "\n");
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  write("base");
  git("add", ".");
  git("commit", "-qm", "base");
  git("switch", "-qc", "feature");
  write("feature");
  git("commit", "-qam", "feature");
  git("switch", "-q", "main");

  return { cwd, git, write, merge: (...args) => run(process.execPath, [cli, "git", "merge", ...args]) };
}

test("merge supports fast-forward, no-ff, and squash", (t) => {
  const { cwd, git, merge } = fixture(t);
  const base = git("rev-parse", "HEAD");
  const feature = git("rev-parse", "feature");
  assert.equal(merge("feature").status, 0);
  assert.equal(git("rev-parse", "HEAD"), feature);

  git("switch", "-qc", "noff", base);
  const noff = merge("--no-ff", "feature", "--json");
  assert.equal(noff.status, 0, noff.stdout + noff.stderr);
  assert.equal(git("show", "-s", "--format=%P", "HEAD"), `${base} ${feature}`);

  git("switch", "-qc", "squash", base);
  assert.equal(merge("--squash", "feature").status, 0);
  assert.equal(git("rev-parse", "HEAD"), base);
  assert.equal(git("show", ":notes.txt"), "feature");
  assert.equal(existsSync(join(cwd, ".git", "MERGE_HEAD")), false);
  assert.equal(merge("--no-ff", "--squash", "feature").status, 1);
  assert.equal(merge().status, 1);
});

test("merge reports conflicts and abort restores the pre-merge files", (t) => {
  const { cwd, git, write, merge } = fixture(t);
  write("main change");
  git("commit", "-qam", "main change");
  const head = git("rev-parse", "HEAD");
  assert.equal(merge("--abort", "feature").status, 1);
  const conflict = merge("feature");
  assert.equal(conflict.status, 1);
  assert.match(conflict.stdout, /CONFLICT/);
  assert.equal(existsSync(join(cwd, ".git", "MERGE_HEAD")), true);
  assert.equal(merge("--abort").status, 0);
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(readFileSync(join(cwd, "notes.txt"), "utf8"), "main change\n");
  assert.equal(git("status", "--short"), "");
  assert.notEqual(merge("--abort").status, 0);
});

test("allow-unrelated-histories combines independent roots and preserves both histories", (t) => {
  const { cwd, git, merge } = fixture(t);
  const head = git("rev-parse", "HEAD");
  git("switch", "-q", "--orphan", "independent");
  writeFileSync(join(cwd, "independent.txt"), "independent\n");
  git("add", "independent.txt");
  git("commit", "-qm", "independent root");
  const independent = git("rev-parse", "HEAD");
  git("switch", "-q", "main");

  const refused = merge("independent");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /unrelated histories/);
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(merge("--abort", "--allow-unrelated-histories").status, 1);

  const merged = merge("--allow-unrelated-histories", "--no-ff", "independent", "--json");
  assert.equal(merged.status, 0, merged.stdout + merged.stderr);
  assert.equal(git("show", "-s", "--format=%P", "HEAD"), `${head} ${independent}`);
  assert.equal(git("show", "HEAD:notes.txt"), "base");
  assert.equal(git("show", "HEAD:independent.txt"), "independent");
});

test("confirmed history replacement moves only the target and saves its former tip", (t) => {
  const { cwd, git, write, merge } = fixture(t);
  write("target-only change");
  git("commit", "-qam", "target");
  const previous = git("rev-parse", "HEAD");
  const source = git("rev-parse", "feature");

  assert.equal(merge("--replace-history", "feature").status, 1);
  assert.equal(merge("--replace-history", "--squash", "--yes", "feature").status, 1);
  assert.equal(git("rev-parse", "HEAD"), previous);
  assert.equal(git("branch", "--list", "vh-backup/*"), "");

  write("unsaved tracked change");
  const dirty = merge("--replace-history", "--yes", "--json", "feature");
  assert.equal(dirty.status, 1);
  assert.match(dirty.stdout, /Commit or stash tracked changes/);
  assert.equal(git("rev-parse", "HEAD"), previous);
  write("target-only change");
  writeFileSync(join(cwd, "local.txt"), "keep me\n");

  const replaced = merge("--replace-history", "--yes", "feature");
  assert.equal(replaced.status, 0, replaced.stdout + replaced.stderr);
  assert.match(replaced.stdout, /Backup branch: vh-backup\//);
  assert.equal(git("branch", "--show-current"), "main");
  assert.equal(git("rev-parse", "HEAD"), source);
  assert.equal(git("rev-parse", "feature"), source);
  assert.equal(git("for-each-ref", "--format=%(objectname)", "refs/heads/vh-backup/"), previous);
  assert.equal(readFileSync(join(cwd, "notes.txt"), "utf8"), "feature\n");
  assert.equal(readFileSync(join(cwd, "local.txt"), "utf8"), "keep me\n");

  const same = merge("--replace-history", "--yes", "--json", "feature");
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.stdout, /already points to the selected commit/);
  assert.equal(git("for-each-ref", "--format=%(objectname)", "refs/heads/vh-backup/"), previous);
});

test("history replacement refuses to overwrite an ignored local file", (t) => {
  const { cwd, git, merge } = fixture(t);
  git("switch", "-q", "feature");
  writeFileSync(join(cwd, "local.txt"), "source copy\n");
  git("add", "local.txt");
  git("commit", "-qm", "track local.txt");
  git("switch", "-q", "main");
  writeFileSync(join(cwd, ".git", "info", "exclude"), "local.txt\n");
  writeFileSync(join(cwd, "local.txt"), "ignored working copy\n");
  const previous = git("rev-parse", "HEAD");

  const blocked = merge("--replace-history", "--yes", "--json", "feature");
  assert.equal(blocked.status, 1);
  assert.match(blocked.stdout, /would be overwritten/);
  assert.match(blocked.stdout, /Backup branch: vh-backup\//);
  assert.equal(git("rev-parse", "HEAD"), previous);
  assert.equal(readFileSync(join(cwd, "local.txt"), "utf8"), "ignored working copy\n");
});
