/** Verifies line attribution through the built CLI against native Git. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

test("blame handles line ranges, whitespace changes, and file errors", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-blame-"));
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
    return result.stdout;
  };
  const blame = (...args) => run(process.execPath, [cli, "git", "blame", ...args]);

  git("init", "-q", "-b", "main");
  const file = "-file name.txt";
  writeFileSync(join(cwd, file), "alpha\nbeta\ngamma\n");
  git("add", "--", file);
  git("-c", "user.name=Ada", "-c", "user.email=ada@example.com", "commit", "-qm", "initial");
  writeFileSync(join(cwd, file), "  alpha\nbeta\ngamma\n");
  git("add", "--", file);
  git("-c", "user.name=Grace", "-c", "user.email=grace@example.com", "commit", "-qm", "indent");

  for (const flags of [[], ["-L", "2,3"], ["-w"], ["-L", "1,1", "-w"]]) {
    const result = blame(...flags, "--", file);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, git("blame", ...flags, "--", file));
  }
  assert.match(blame("-L", "1,1", "--", file).stdout, /Grace/);
  assert.match(blame("-L", "1,1", "-w", "--", file).stdout, /Ada/);
  const json = blame("-L", "2,2", "--json", "--", file);
  assert.equal(json.status, 0, json.stderr);
  assert.match(json.stdout, /beta/);

  const missing = blame();
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /file path is required/i);
  assert.notEqual(blame("missing.txt").status, 0);
  assert.notEqual(blame("-L", "20,30", "--", file).status, 0);
});
