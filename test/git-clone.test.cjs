/** Verifies the clone options using local file URLs, without network access. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");

const cli = resolve(__dirname, "../dist/bin/index.js");

test("clone supports shallow branches, mirrors, recursive submodules, and invalid input", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-clone-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (directory, command, args) => spawnSync(command, args, {
    cwd: directory,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", GIT_ALLOW_PROTOCOL: "file" },
    timeout: 10000,
  });
  const git = (directory, ...args) => {
    const result = run(directory, "git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const init = (name) => {
    const directory = join(cwd, name);
    mkdirSync(directory);
    git(directory, "init", "-q", "-b", "main");
    git(directory, "config", "user.name", "Test");
    git(directory, "config", "user.email", "test@example.com");
    return directory;
  };
  const clone = (...args) => run(cwd, process.execPath, [cli, "git", "clone", ...args]);

  const source = init("source repo");
  writeFileSync(join(source, "file.txt"), "source\n");
  git(source, "add", ".");
  git(source, "commit", "-qm", "base");
  git(source, "switch", "-qc", "feature");
  git(source, "commit", "--allow-empty", "-qm", "feature");
  git(source, "switch", "-q", "main");
  const url = pathToFileURL(source).href;

  const shallow = clone("--depth", "1", "-b", "feature", url, "shallow clone", "--json");
  assert.equal(shallow.status, 0, shallow.stdout + shallow.stderr);
  const shallowDir = join(cwd, "shallow clone");
  assert.equal(git(shallowDir, "rev-parse", "--is-shallow-repository"), "true");
  assert.equal(git(shallowDir, "rev-list", "--count", "HEAD"), "1");
  assert.equal(git(shallowDir, "branch", "--show-current"), "feature");

  const mirror = clone("--mirror", url, "mirror.git");
  assert.equal(mirror.status, 0, mirror.stderr);
  const mirrorDir = join(cwd, "mirror.git");
  assert.equal(git(mirrorDir, "rev-parse", "--is-bare-repository"), "true");
  assert.equal(git(mirrorDir, "show-ref", "--heads"), git(source, "show-ref", "--heads"));
  assert.equal(git(mirrorDir, "config", "--get", "remote.origin.mirror"), "true");
  assert.equal(existsSync(join(mirrorDir, "file.txt")), false);

  const child = init("submodule");
  writeFileSync(join(child, "child.txt"), "nested checkout\n");
  git(child, "add", ".");
  git(child, "commit", "-qm", "submodule base");
  git(source, "submodule", "add", pathToFileURL(child).href, "vendor/child");
  git(source, "commit", "-qm", "add submodule");
  const recursive = clone("--recurse-submodules", url, "recursive");
  assert.equal(recursive.status, 0, recursive.stderr);
  assert.equal(readFileSync(join(cwd, "recursive", "vendor", "child", "child.txt"), "utf8"), "nested checkout\n");

  assert.equal(clone("--depth", "0", url, "invalid").status, 1);
  assert.equal(existsSync(join(cwd, "invalid")), false);
  assert.notEqual(clone("-b", "missing", url, "missing").status, 0);
  assert.notEqual(clone(url, "recursive").status, 0);
  assert.equal(clone("--json").status, 1);
});
