/** Verifies reset, stash, and tag commands against temporary repositories. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { delimiter, join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-recovery-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args, env = {}) => spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", GIT_ALLOW_PROTOCOL: "file", ...env },
    timeout: 10000,
  });
  const ok = (result) => {
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout.trim();
  };
  const git = (...args) => ok(run("git", args));
  const vh = (...args) => run(process.execPath, [cli, "git", ...args]);
  const file = join(cwd, "notes.txt");
  const write = (text) => writeFileSync(file, text + "\n");
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  write("original");
  git("add", ".");
  git("commit", "-qm", "base");
  return { cwd, file, write, git, vh, run, ok };
}

test("soft and mixed resets preserve the expected layers and hard reset requires confirmation", (t) => {
  const { cwd, file, write, git, vh, run, ok } = fixture(t);
  const base = git("rev-parse", "HEAD");
  write("committed");
  git("commit", "-qam", "second");
  write("staged");
  git("add", "notes.txt");
  write("working");

  // Intercept hard reset at the Git process boundary so this test never runs it.
  const realGit = ok(spawnSync("which", ["git"], { encoding: "utf8" }));
  const bin = join(cwd, "bin");
  mkdirSync(bin);
  const log = join(cwd, "hard-reset.args");
  writeFileSync(join(bin, "git"), `#!/bin/sh
if [ "$1" = reset ] && [ "$2" = --hard ]; then
  printf '%s\\n' "$@" > "$VH_TEST_HARD_LOG"
  exit 0
fi
exec "$VH_TEST_REAL_GIT" "$@"
`, { mode: 0o755 });
  const hard = (...flags) => run(process.execPath, [cli, "git", "reset", "--hard", ...flags], {
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    VH_TEST_HARD_LOG: log,
    VH_TEST_REAL_GIT: realGit,
  });
  assert.equal(hard(base, "--json").status, 1);
  assert.equal(existsSync(log), false);
  ok(hard(base, "--yes", "--json"));
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), ["reset", "--hard", base, "--"]);

  ok(vh("reset", "--soft", base));
  assert.equal(git("rev-parse", "HEAD"), base);
  assert.equal(git("show", ":notes.txt"), "staged");
  assert.equal(readFileSync(file, "utf8"), "working\n");

  ok(vh("reset", "--mixed", base, "--json"));
  assert.equal(git("show", ":notes.txt"), "original");
  assert.equal(readFileSync(file, "utf8"), "working\n");
  assert.notEqual(vh("reset", "--soft", "--mixed", base).status, 0);
  assert.notEqual(vh("reset", "--soft", "missing-revision").status, 0);
});

test("stash supports named saves, list, apply, pop, confirmed drop, and branch", (t) => {
  const { file, write, git, vh, ok } = fixture(t);
  const base = git("rev-parse", "HEAD");
  const entry = "stash@{0}";
  write("first change");
  ok(vh("stash", "push", "-m", "wip"));
  assert.equal(readFileSync(file, "utf8"), "original\n");
  assert.match(ok(vh("stash", "list")), /wip/);

  ok(vh("stash", "apply", entry));
  assert.equal(readFileSync(file, "utf8"), "first change\n");
  assert.match(git("stash", "list"), /wip/);
  write("original");
  ok(vh("stash", "pop", entry));
  assert.equal(readFileSync(file, "utf8"), "first change\n");
  assert.equal(git("stash", "list"), "");

  ok(vh("stash", "push", "-m", "drop me", "--json"));
  assert.equal(vh("stash", "drop", entry, "--json").status, 1);
  assert.match(git("stash", "list"), /drop me/);
  ok(vh("stash", "drop", entry, "--yes", "--json"));
  assert.equal(git("stash", "list"), "");

  write("branch change");
  ok(vh("stash", "push", "-m", "on a branch"));
  git("commit", "--allow-empty", "-qm", "advance main");
  ok(vh("stash", "branch", "work-in-progress", entry));
  assert.equal(git("branch", "--show-current"), "work-in-progress");
  assert.equal(git("rev-parse", "HEAD"), base);
  assert.equal(readFileSync(file, "utf8"), "branch change\n");
  assert.equal(git("stash", "list"), "");
  assert.notEqual(vh("stash", "apply", entry).status, 0);
});

test("annotated tags retain their message and can be published through push --tags", (t) => {
  const { cwd, git, vh, ok } = fixture(t);
  const old = git("rev-parse", "HEAD");
  git("commit", "--allow-empty", "-qm", "next");
  assert.equal(vh("tag", "-a", "v1.0.0", "--json").status, 1);
  ok(vh("tag", "-a", "v1.0.0", "-m", "Release v1.0.0", old, "--json"));
  assert.equal(git("cat-file", "-t", "v1.0.0"), "tag");
  assert.equal(git("rev-parse", "v1.0.0^{}"), old);
  assert.match(git("cat-file", "-p", "v1.0.0"), /Release v1\.0\.0/);
  assert.equal(ok(vh("tag", "--list", "v1*")), "v1.0.0");
  assert.notEqual(vh("tag", "-a", "v1.0.0", "-m", "duplicate").status, 0);

  const remote = join(cwd, "remote.git");
  git("init", "-q", "--bare", remote);
  git("remote", "add", "origin", remote);
  ok(vh("push", "origin", "--tags"));
  assert.equal(git("--git-dir", remote, "rev-parse", "v1.0.0^{}"), old);
});
