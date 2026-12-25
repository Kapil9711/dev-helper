/** Verifies working-tree, index, and history effects in isolated repositories. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-restore-revert-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (directory, command, args) => spawnSync(command, args, {
    cwd: directory,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", GIT_EDITOR: "true" },
    timeout: 10000,
  });
  const git = (...args) => {
    const result = run(cwd, "git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const vh = (...args) => run(cwd, process.execPath, [cli, "git", ...args]);
  const write = (file, text) => writeFileSync(join(cwd, file), text + "\n");
  const commit = (file, text, subject) => {
    write(file, text);
    git("add", "--", file);
    git("commit", "-qm", subject);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  return { cwd, git, vh, write, commit, run };
}

test("restore preserves staged edits by default and unstages without touching file contents", (t) => {
  const { cwd, git, vh, write, commit, run } = fixture(t);
  const file = "-file name.txt";
  const base = commit(file, "committed", "base");
  write(file, "staged");
  git("add", "--", file);
  write(file, "working");

  assert.equal(vh("restore", "--json", "--", file).status, 0);
  assert.equal(readFileSync(join(cwd, file), "utf8"), "staged\n");
  assert.equal(git("show", `:${file}`), "staged");

  write(file, "keep my edits");
  assert.equal(vh("restore", "--staged", "--json", "--", file).status, 0);
  assert.equal(readFileSync(join(cwd, file), "utf8"), "keep my edits\n");
  assert.equal(git("show", `:${file}`), "committed");
  assert.equal(git("rev-parse", "HEAD"), base);

  write("new.txt", "new content");
  git("add", "new.txt");
  assert.equal(vh("restore", "--staged", "--json", "new.txt").status, 0);
  assert.equal(existsSync(join(cwd, "new.txt")), true);
  assert.equal(git("ls-files", "new.txt"), "");
  assert.notEqual(vh("restore", "new.txt", "--json").status, 0);
  assert.equal(readFileSync(join(cwd, "new.txt"), "utf8"), "new content\n");

  mkdirSync(join(cwd, "nested"));
  const service = resolve(__dirname, "../dist/features/git/git.service.js");
  const listed = run(join(cwd, "nested"), process.execPath, ["-e", `
    require(process.argv[1]).gitCommandService.listRestorePaths(false).then(
      result => console.log(JSON.stringify(result))
    );
  `, service]);
  assert.equal(listed.status, 0, listed.stderr);
  assert.deepEqual(JSON.parse(listed.stdout), [file]);
  assert.equal(vh("restore", "--json").status, 1);
});

test("revert creates an inverse commit and preserves the original history", (t) => {
  const { git, vh, commit } = fixture(t);
  const base = commit("notes.txt", "original", "base");
  const change = commit("notes.txt", "changed", "edit notes");
  const reverted = vh("revert", change, "--json");
  assert.equal(reverted.status, 0, reverted.stdout + reverted.stderr);
  assert.equal(git("rev-parse", "HEAD^"), change);
  assert.equal(git("rev-parse", "HEAD^^"), base);
  assert.equal(git("show", "HEAD:notes.txt"), "original");
  assert.match(git("log", "-1", "--format=%s"), /^Revert "edit notes"$/);
  assert.notEqual(vh("revert", "--json", "missing").status, 0);
});

test("revert can abort or continue after staging a resolution", (t) => {
  const { cwd, git, vh, write, commit } = fixture(t);
  commit("notes.txt", "original", "base");
  const change = commit("notes.txt", "changed", "edit notes");
  const before = commit("notes.txt", "later edits", "later commit");

  const conflict = vh("revert", change);
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stdout + conflict.stderr, /CONFLICT/);
  assert.equal(vh("revert", "--abort", "--json").status, 0);
  assert.equal(git("rev-parse", "HEAD"), before);
  assert.equal(readFileSync(join(cwd, "notes.txt"), "utf8"), "later edits\n");

  assert.notEqual(vh("revert", change).status, 0);
  write("notes.txt", "resolved");
  git("add", "notes.txt");
  assert.equal(vh("revert", "--continue", "--json").status, 1);
  const continued = vh("revert", "--continue");
  assert.equal(continued.status, 0, continued.stdout + continued.stderr);
  assert.equal(git("rev-parse", "HEAD^"), before);
  assert.equal(git("show", "HEAD:notes.txt"), "resolved");
  assert.notEqual(vh("revert", "--abort", "--json").status, 0);
});
