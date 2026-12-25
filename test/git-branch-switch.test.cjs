/** Exercises modern branch commands with exclusively temporary Git refs. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

test("branch lists tracking details and distinguishes safe and force deletion", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-branch-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args) => spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", NO_COLOR: "1" },
    timeout: 10000,
  });
  const git = (...args) => {
    const result = run("git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const vh = (...args) => run(process.execPath, [cli, "git", ...args]);

  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("commit", "--allow-empty", "-qm", "base");
  git("remote", "add", "origin", ".");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  git("branch", "--set-upstream-to=origin/main", "main");

  for (const flags of [["-a"], ["-vv"], ["-a", "-vv"]]) {
    const listing = vh("branch", ...flags);
    assert.equal(listing.status, 0, listing.stderr);
    assert.equal(listing.stdout, git("branch", ...flags));
    assert.match(listing.stdout, /origin\/main/);
  }

  assert.equal(vh("switch", "-c", "feature/merged").status, 0);
  assert.equal(git("branch", "--show-current").trim(), "feature/merged");
  assert.notEqual(vh("branch", "-D", "feature/merged").status, 0);
  assert.equal(vh("switch", "main").status, 0);
  assert.equal(vh("branch", "-d", "feature/merged").status, 0);

  assert.equal(vh("switch", "-c", "feature/unmerged").status, 0);
  git("commit", "--allow-empty", "-qm", "unmerged");
  assert.equal(vh("switch", "main").status, 0);
  const safe = vh("branch", "-d", "feature/unmerged");
  assert.notEqual(safe.status, 0);
  assert.match(safe.stderr, /not fully merged/);
  assert.match(git("branch", "--list", "feature/unmerged"), /feature\/unmerged/);
  assert.equal(vh("branch", "-D", "feature/unmerged").status, 0);
  assert.equal(git("branch", "--list", "feature/unmerged"), "");

  assert.notEqual(vh("branch", "-d").status, 0);
  assert.notEqual(vh("branch", "-a", "-D", "main").status, 0);
  assert.notEqual(vh("switch", "-c", "bad name").status, 0);
});
