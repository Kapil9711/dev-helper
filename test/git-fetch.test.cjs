/** Verifies fetch, pruning, and tag behavior using local repositories. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

test("fetch updates refs from one or all remotes and prunes only stale tracking refs", (t) => {
  const root = mkdtempSync(join(tmpdir(), "vh-git-fetch-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (cwd, command, args) => spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", GIT_ALLOW_PROTOCOL: "file" },
    timeout: 10000,
  });
  const git = (cwd, ...args) => {
    const result = run(cwd, "git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const init = (name) => {
    const cwd = join(root, name);
    mkdirSync(cwd);
    git(cwd, "init", "-q", "-b", "main");
    git(cwd, "-c", "user.name=Test", "-c", "user.email=test@example.com",
      "commit", "--allow-empty", "-qm", name);
    return cwd;
  };

  const origin = init("origin repo");
  const backup = init("backup repo");
  const cwd = init("workspace");
  const fetch = (...args) => run(cwd, process.execPath, [cli, "git", "fetch", ...args]);
  git(origin, "tag", "origin-tag");
  git(backup, "tag", "backup-tag");
  git(cwd, "config", "fetch.prune", "false");
  git(cwd, "remote", "add", "origin", origin);
  git(cwd, "remote", "add", "backup", backup);
  git(cwd, "config", "remote.origin.tagOpt", "--no-tags");
  git(cwd, "config", "remote.backup.tagOpt", "--no-tags");
  const head = git(cwd, "rev-parse", "HEAD");
  git(cwd, "branch", "stale");
  git(cwd, "tag", "local-only");
  git(cwd, "update-ref", "refs/remotes/origin/stale", head);

  const selected = fetch("origin", "--json");
  assert.equal(selected.status, 0, selected.stdout + selected.stderr);
  assert.equal(git(cwd, "rev-parse", "refs/remotes/origin/main"), git(origin, "rev-parse", "HEAD"));
  assert.equal(git(cwd, "for-each-ref", "--format=%(refname)", "refs/remotes/backup"), "");
  assert.equal(git(cwd, "tag", "--list"), "local-only");
  assert.equal(git(cwd, "rev-parse", "refs/remotes/origin/stale"), head);

  assert.equal(fetch("--all", "origin").status, 1);
  const fetched = fetch("--all", "--prune", "--tags");
  assert.equal(fetched.status, 0, fetched.stdout + fetched.stderr);
  assert.equal(git(cwd, "rev-parse", "refs/remotes/backup/main"), git(backup, "rev-parse", "HEAD"));
  assert.equal(git(cwd, "for-each-ref", "--format=%(refname)", "refs/remotes/origin/stale"), "");
  assert.equal(git(cwd, "branch", "--list", "stale"), "stale");
  assert.equal(git(cwd, "tag", "--list"), "backup-tag\nlocal-only\norigin-tag");
  assert.equal(git(cwd, "rev-parse", "HEAD"), head);

  assert.notEqual(fetch("missing", "--json").status, 0);
});
