/** Exercises modern branch commands with exclusively temporary Git refs. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

test("branch lists tracking details and distinguishes safe and force deletion", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-branch-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args) => spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", NO_COLOR: "1" },
    timeout: 10000,
  });
  const git = (...args) => {
    const result = run("git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const vh = (...args) => run(process.execPath, [cli, "git", ...args]);

  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("commit", "--allow-empty", "-qm", "base");
  git("remote", "add", "origin", ".");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  git("branch", "--set-upstream-to=origin/main", "main");

  for (const flags of [["-a"], ["-vv"], ["-a", "-vv"]]) {
    const listing = vh("branch", ...flags);
    assert.equal(listing.status, 0, listing.stderr);
    assert.equal(listing.stdout, git("branch", ...flags));
    assert.match(listing.stdout, /origin\/main/);
  }

  assert.equal(vh("switch", "-c", "feature/merged").status, 0);
  assert.equal(git("branch", "--show-current").trim(), "feature/merged");
  assert.notEqual(vh("branch", "-D", "feature/merged").status, 0);
  assert.equal(vh("switch", "main").status, 0);
  assert.equal(vh("branch", "-d", "feature/merged").status, 0);

  assert.equal(vh("switch", "-c", "feature/unmerged").status, 0);
  git("commit", "--allow-empty", "-qm", "unmerged");
  assert.equal(vh("switch", "main").status, 0);
  const safe = vh("branch", "-d", "feature/unmerged");
  assert.notEqual(safe.status, 0);
  assert.match(safe.stderr, /not fully merged/);
  assert.match(git("branch", "--list", "feature/unmerged"), /feature\/unmerged/);
  assert.equal(vh("branch", "-D", "feature/unmerged").status, 0);
  assert.equal(git("branch", "--list", "feature/unmerged"), "");

  assert.notEqual(vh("branch", "-d").status, 0);
  assert.notEqual(vh("branch", "-a", "-D", "main").status, 0);
  assert.notEqual(vh("switch", "-c", "bad name").status, 0);
});

test("remote picker lists tracking refs, omits aliases, and can create a tracked branch", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-remote-switch-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args) => {
    const result = spawnSync(command, args, {
      cwd,
      encoding: "utf8",
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
      timeout: 10000,
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const git = (...args) => run("git", args);

  git("init", "-q", "-b", "main");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--allow-empty", "-qm", "base");
  git("remote", "add", "origin", ".");
  git("update-ref", "refs/remotes/origin/feature/remote", "HEAD");
  git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/feature/remote");

  const service = resolve(__dirname, "../dist/features/git/git.service.js");
  const call = (expression) => JSON.parse(run(process.execPath, ["-e", `
    const { gitCommandService } = require(process.argv[1]);
    ${expression}.then(result => console.log(JSON.stringify(result)));
  `, service]));

  const branches = call("gitCommandService.listBranchChoices(true)");
  assert.deepEqual(branches.map(({ name, remote }) => [name, remote]), [
    ["main", false],
    ["origin/feature/remote", true],
  ]);
  assert.deepEqual(call("gitCommandService.listBranchChoices()").map(({ name }) => name), ["main"]);

  const result = call('gitCommandService.gitSwitch("refs/remotes/origin/feature/remote", undefined, true)');
  assert.equal(result.success, true, result.stderr);
  assert.equal(git("branch", "--show-current"), "feature/remote");
  assert.equal(git("rev-parse", "--abbrev-ref", "@{upstream}"), "origin/feature/remote");
});
