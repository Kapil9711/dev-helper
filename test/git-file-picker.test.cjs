/** Verifies working-tree and historical file choices using real Git data. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

test("file choices include nested paths and respect the selected revision", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-files-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const nested = join(cwd, "nested");
  mkdirSync(nested);
  const run = (command, args, directory = cwd) => {
    const result = spawnSync(command, args, { cwd: directory, encoding: "utf8", timeout: 10000 });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const git = (...args) => run("git", args);
  const service = resolve(__dirname, "../dist/features/git/git.service.js");
  const list = (...args) => JSON.parse(run(process.execPath, ["-e",
    "require(process.argv[1]).gitCommandService.listFilePickerPaths(process.argv[2]).then(result => console.log(JSON.stringify(result)))",
    service, ...args], nested));

  git("init", "-q", "-b", "main");
  assert.deepEqual(list().paths, []);
  writeFileSync(join(cwd, "root.txt"), "root\n");
  writeFileSync(join(nested, "file name.txt"), "nested\n");
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "initial");
  git("rm", "root.txt");
  writeFileSync(join(cwd, "untracked.txt"), "untracked\n");

  const working = list();
  assert.deepEqual(working.paths, ["nested/file name.txt"]);
  assert.equal(working.root, git("rev-parse", "--show-toplevel").trim());
  assert.deepEqual(list("HEAD").paths, ["nested/file name.txt", "root.txt"]);
  assert.equal(list("missing-revision").success, false);
});
