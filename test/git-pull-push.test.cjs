/** Verifies pull integration and push modes with local Git repositories. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "vh-git-sync-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (cwd, command, args) => spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", GIT_ALLOW_PROTOCOL: "file" },
    timeout: 15000,
  });
  const git = (cwd, ...args) => {
    const result = run(cwd, "git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const vh = (cwd, ...args) => run(cwd, process.execPath, [cli, "git", ...args]);
  const ok = (result) => assert.equal(result.status, 0, result.stdout + result.stderr);
  const identity = (cwd) => {
    git(cwd, "config", "user.name", "Test");
    git(cwd, "config", "user.email", "test@example.com");
  };
  const commit = (cwd, file, message) => {
    writeFileSync(join(cwd, file), message + "\n");
    git(cwd, "add", file);
    git(cwd, "commit", "-qm", message);
    return git(cwd, "rev-parse", "HEAD");
  };

  const remote = join(root, "remote.git");
  const writer = join(root, "writer");
  git(root, "init", "-q", "--bare", "-b", "main", remote);
  mkdirSync(writer);
  git(writer, "init", "-q", "-b", "main");
  identity(writer);
  commit(writer, "initial.txt", "initial");
  git(writer, "remote", "add", "origin", remote);

  const clone = (name) => {
    const cwd = join(root, name);
    git(root, "clone", "-q", remote, cwd);
    identity(cwd);
    return cwd;
  };
  return { git, vh, ok, writer, remote, commit, clone };
}

test("push sets upstream, sends tags, deletes remote refs, and protects stale leases", (t) => {
  const { git, vh, ok, writer, remote, commit, clone } = fixture(t);
  ok(vh(writer, "push", "-u", "origin", "main", "--json"));
  assert.equal(git(writer, "rev-parse", "--abbrev-ref", "@{upstream}"), "origin/main");

  git(writer, "tag", "v1");
  ok(vh(writer, "push", "--tags", "origin"));
  assert.equal(git(remote, "tag", "--list"), "v1");

  git(writer, "branch", "obsolete");
  ok(vh(writer, "push", "origin", "obsolete"));
  assert.equal(vh(writer, "push", "--delete", "origin").status, 1);
  ok(vh(writer, "push", "--delete", "origin", "obsolete"));
  assert.equal(git(remote, "branch", "--list", "obsolete"), "");
  assert.equal(git(writer, "branch", "--list", "obsolete"), "obsolete");

  const other = clone("other");
  const remoteTip = commit(other, "remote.txt", "remote update");
  git(other, "push", "origin", "main");
  const localTip = commit(writer, "local.txt", "local update");
  const stale = vh(writer, "push", "--force-with-lease", "origin", "main");
  assert.notEqual(stale.status, 0);
  assert.match(stale.stderr, /stale info/i);
  assert.equal(git(remote, "rev-parse", "main"), remoteTip);

  git(writer, "fetch", "origin");
  assert.equal(vh(writer, "push", "--force-with-lease", "--force-unsafe", "origin", "main").status, 1);
  assert.equal(git(remote, "rev-parse", "main"), remoteTip);
  ok(vh(writer, "push", "--force-with-lease", "origin", "main"));
  assert.equal(git(remote, "rev-parse", "main"), localTip);
});

test("pull fast-forwards when possible, refuses divergence, and rebases local commits", (t) => {
  const { git, vh, ok, writer, commit, clone } = fixture(t);
  git(writer, "push", "-u", "origin", "main");
  const reader = clone("reader");

  const fastForwardTip = commit(writer, "first.txt", "fast-forward update");
  git(writer, "push");
  ok(vh(reader, "pull", "--ff-only", "origin", "main", "--json"));
  assert.equal(git(reader, "rev-parse", "HEAD"), fastForwardTip);

  const localTip = commit(reader, "local.txt", "local change");
  const remoteTip = commit(writer, "remote.txt", "remote change");
  git(writer, "push");

  const refused = vh(reader, "pull", "--ff-only");
  assert.notEqual(refused.status, 0);
  assert.equal(git(reader, "rev-parse", "HEAD"), localTip);
  ok(vh(reader, "pull", "--rebase", "origin", "main"));
  assert.notEqual(git(reader, "rev-parse", "HEAD"), localTip);
  assert.equal(git(reader, "rev-parse", "HEAD^"), remoteTip);
  assert.equal(git(reader, "show", "HEAD:local.txt"), "local change");
  ok(vh(reader, "pull", "main"));
});
