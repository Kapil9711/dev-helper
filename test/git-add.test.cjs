/** Checks staging behavior in an isolated Git repository. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

test("add stages paths, tracked changes, ignored files, and selected hunks", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-add-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args, input) => spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    input,
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null" },
    timeout: 10000,
  });
  const git = (...args) => {
    const result = run("git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const add = (args, input) => run(process.execPath, [cli, "git", "add", ...args], input);
  const staged = () => git("diff", "--cached", "--name-only").trim().split("\n");
  const write = (name, text = "") => writeFileSync(join(cwd, name), text);

  git("init", "-q", "-b", "main");
  write(".gitignore", "*.ignored\n");
  write("tracked.txt", "first\n");
  write("deleted.txt", "first\n");
  assert.equal(add([".", "--json"]).status, 0);
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "initial");

  write("tracked.txt", "second\n");
  rmSync(join(cwd, "deleted.txt"));
  write("new file.txt");
  write("chosen.ignored");
  write("other.ignored");

  assert.equal(add(["-u", "--json"]).status, 0);
  assert.deepEqual(staged(), ["deleted.txt", "tracked.txt"]);
  assert.equal(add(["new file.txt", "--json"]).status, 0);
  assert.equal(add(["chosen.ignored", "--json"]).status, 1);
  assert.equal(add(["-f", "chosen.ignored", "--json"]).status, 0);
  assert.deepEqual(staged(), ["chosen.ignored", "deleted.txt", "new file.txt", "tracked.txt"]);

  write("tracked.txt", "third\n");
  const patch = add(["--patch", "tracked.txt"], "y\n");
  assert.equal(patch.status, 0, patch.stderr);
  assert.match(patch.stdout, /Stage this hunk/);
  assert.equal(git("show", ":tracked.txt"), "third\n");
  assert.equal(add([]).status, 1);
  assert.equal(add(["--patch", "--json"]).status, 1);
});
