/** Exercises native rebase operations in temporary repositories. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-rebase-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args, env = {}) => spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", GIT_EDITOR: "true", ...env },
    timeout: 10000,
  });
  const git = (...args) => {
    const result = run("git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const commit = (path, text, subject) => {
    writeFileSync(join(cwd, path), text + "\n");
    git("add", path);
    git("commit", "-qm", subject);
  };
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  commit("base.txt", "base", "base");
  return { cwd, git, commit, run, rebase: (...args) => run(process.execPath, [cli, "git", "rebase", ...args]) };
}

test("rebase replays changes and interactive mode lets the todo editor drop a commit", (t) => {
  const { cwd, git, commit, run, rebase } = fixture(t);
  git("branch", "feature");
  commit("upstream.txt", "upstream", "upstream");
  git("switch", "-q", "feature");
  commit("one.txt", "first", "feature one");
  commit("two.txt", "second", "feature two");
  const oldTip = git("rev-parse", "HEAD");

  const replayed = rebase("main", "--json");
  assert.equal(replayed.status, 0, replayed.stdout + replayed.stderr);
  assert.notEqual(git("rev-parse", "HEAD"), oldTip);
  assert.equal(git("rev-parse", "HEAD~2"), git("rev-parse", "main"));
  assert.deepEqual(git("log", "-2", "--format=%s").split("\n"), ["feature two", "feature one"]);

  const editor = join(cwd, "todo-editor.cjs");
  writeFileSync(editor, `
const fs = require("node:fs");
const file = process.argv[2];
const todo = fs.readFileSync(file, "utf8");
if (!todo.match(/^pick .+ feature two$/m)) process.exit(1);
fs.writeFileSync(file, todo.replace(/^pick (.+ feature two)$/m, "drop $1"));
`);
  const interactive = run(process.execPath, [cli, "git", "rebase", "-i", "HEAD~2"], {
    GIT_SEQUENCE_EDITOR: `"${process.execPath}" "${editor}"`,
  });
  assert.equal(interactive.status, 0, interactive.stdout + interactive.stderr);
  assert.equal(git("log", "-1", "--format=%s"), "feature one");
  assert.equal(git("rev-parse", "HEAD^"), git("rev-parse", "main"));
  assert.equal(existsSync(join(cwd, "two.txt")), false);
  assert.equal(rebase("-i", "HEAD~1", "--json").status, 1);
});

test("paused rebases can abort or continue after resolving and staging conflicts", (t) => {
  const { cwd, git, commit, rebase } = fixture(t);
  git("branch", "feature");
  commit("base.txt", "upstream", "upstream");
  git("switch", "-q", "feature");
  commit("base.txt", "feature", "feature");
  const oldTip = git("rev-parse", "HEAD");

  const conflict = rebase("main");
  assert.equal(conflict.status, 1);
  assert.match(conflict.stdout + conflict.stderr, /CONFLICT/);
  assert.equal(rebase("--abort", "main").status, 1);
  assert.equal(rebase("--abort").status, 0);
  assert.equal(git("rev-parse", "HEAD"), oldTip);
  assert.equal(readFileSync(join(cwd, "base.txt"), "utf8"), "feature\n");

  assert.equal(rebase("main").status, 1);
  writeFileSync(join(cwd, "base.txt"), "resolved\n");
  git("add", "base.txt");
  const resumed = rebase("--continue");
  assert.equal(resumed.status, 0, resumed.stdout + resumed.stderr);
  assert.equal(git("branch", "--show-current"), "feature");
  assert.equal(git("rev-parse", "HEAD^"), git("rev-parse", "main"));
  assert.equal(git("show", "HEAD:base.txt"), "resolved");
  assert.notEqual(rebase("--continue").status, 0);
  assert.equal(rebase().status, 1);
});
