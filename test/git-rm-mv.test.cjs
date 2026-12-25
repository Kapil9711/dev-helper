/** Checks that cached removal and moves update the index and working tree as expected. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

test("rm --cached keeps working files and mv stages a rename", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-rm-mv-"));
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
  const vh = (...args) => run(process.execPath, [cli, "git", ...args]);

  git("init", "-q", "-b", "main");
  writeFileSync(join(cwd, "-keep file.txt"), "keep this content\n");
  writeFileSync(join(cwd, "old name.txt"), "move this content\n");
  writeFileSync(join(cwd, "existing.txt"), "existing content\n");
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "initial");

  assert.equal(vh("rm", "--", "-keep file.txt").status, 1);
  assert.equal(vh("rm", "--cached", "--json", "--", "-keep file.txt").status, 0);
  assert.equal(readFileSync(join(cwd, "-keep file.txt"), "utf8"), "keep this content\n");
  assert.equal(git("ls-files", "--", "-keep file.txt"), "");
  assert.match(git("diff", "--cached", "--name-status"), /D\s+-keep file\.txt/);

  assert.equal(vh("mv", "old name.txt", "existing.txt", "--json").status, 1);
  assert.equal(readFileSync(join(cwd, "existing.txt"), "utf8"), "existing content\n");
  assert.equal(vh("mv", join(cwd, "old name.txt"), "new name.txt", "--json").status, 0);
  assert.equal(existsSync(join(cwd, "old name.txt")), false);
  assert.equal(readFileSync(join(cwd, "new name.txt"), "utf8"), "move this content\n");
  assert.match(git("diff", "--cached", "--name-status"), /R100\s+old name\.txt\s+new name\.txt/);
  assert.equal(vh("mv", "new name.txt").status, 1);
  assert.equal(vh("rm", "--cached", "missing.txt", "--json").status, 1);
});
