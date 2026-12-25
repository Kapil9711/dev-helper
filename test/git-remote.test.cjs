/** Verifies local remote management without making any network requests. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

test("remote adds, lists, renames, updates and removes local configuration", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-remote-"));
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
  const remote = (...args) => run(process.execPath, [cli, "git", "remote", ...args]);
  const change = (...args) => {
    const result = remote(...args, "--json");
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout;
  };

  git("init", "-q", "-b", "main");
  assert.equal(remote().stdout, "");
  assert.equal(remote("add", "origin").status, 1);

  const oldUrl = "https://example.com/old.git";
  assert.ok(!change("add", "origin", oldUrl).includes(oldUrl));
  assert.notEqual(remote("add", "origin", "https://example.com/duplicate.git").status, 0);
  assert.equal(git("remote", "get-url", "origin"), oldUrl);
  assert.equal(remote().stdout.trim(), "origin");
  const listing = remote("-v");
  assert.equal(listing.status, 0, listing.stderr);
  assert.equal(listing.stdout.trim(), git("remote", "-v"));

  change("rename", "origin", "upstream");
  assert.equal(git("remote"), "upstream");
  assert.equal(git("remote", "get-url", "upstream"), oldUrl);

  git("remote", "set-url", "--push", "upstream", "ssh://example.com/push.git");
  const newUrl = "https://example.com/new.git";
  assert.ok(!change("set-url", "upstream", newUrl).includes(newUrl));
  assert.equal(git("remote", "get-url", "upstream"), newUrl);
  assert.equal(git("remote", "get-url", "--push", "upstream"), "ssh://example.com/push.git");
  assert.notEqual(remote("set-url", "missing", newUrl).status, 0);

  assert.notEqual(remote("remove", "upstream", "unexpected").status, 0);
  assert.equal(git("remote"), "upstream");
  change("remove", "upstream");
  assert.equal(git("remote"), "");
  assert.notEqual(remote("remove", "upstream").status, 0);
});
