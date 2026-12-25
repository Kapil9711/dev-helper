/** Verifies status flags through the compiled CLI against a real Git repository. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-status-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args) =>
    spawnSync(command, args, {
      cwd,
      encoding: "utf8",
      env: { ...process.env, LC_ALL: "C", NO_COLOR: "1" },
      timeout: 10000,
    });
  return { cwd, run, status: (...flags) => run(process.execPath, [cli, "git", "status", ...flags]) };
}

test("short and long option names combine with --ignored", (t) => {
  const { cwd, run, status } = fixture(t);
  assert.equal(run("git", ["init", "-b", "main"]).status, 0);
  writeFileSync(join(cwd, ".gitignore"), "ignored.txt\n");
  writeFileSync(join(cwd, "ignored.txt"), "");
  writeFileSync(join(cwd, "untracked.txt"), "");

  for (const flags of [["-s", "-b"], ["--short", "--branch"]]) {
    const result = status(...flags, "--ignored");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^## No commits yet on main$/m);
    assert.match(result.stdout, /^\?\? untracked\.txt$/m);
    assert.match(result.stdout, /^!! ignored\.txt$/m);
  }
});

test("non-interactive status uses the standard format and supports empty short output", (t) => {
  const { run, status } = fixture(t);
  assert.equal(run("git", ["init", "-b", "main"]).status, 0);
  const standard = status();
  assert.equal(standard.status, 0, standard.stderr);
  assert.match(standard.stdout, /^On branch main$/m);
  const short = status("--short", "--json");
  assert.equal(short.status, 0, short.stderr);
  assert.match(short.stdout, /stdout: ''/);
});

test("status reports Git errors outside a repository", (t) => {
  const result = fixture(t).status("--short", "--json");
  assert.match(result.stdout, /not a git repository/);
  assert.match(result.stdout, /success: false/);
});
