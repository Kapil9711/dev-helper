/** Verifies the final workflow against local Git repositories and a local remote. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const prompt = resolve(__dirname, "../dist/shared/helpers/prompt/prompt.js");
const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "vh-git-final-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (cwd, command, args, env = {}) => spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_ALLOW_PROTOCOL: "file", GIT_MERGE_AUTOEDIT: "no", NO_COLOR: "1", ...env,
    },
    timeout: 15000,
  });
  const git = (cwd, ...args) => {
    const result = run(cwd, "git", args);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout.trim();
  };
  const identify = (cwd) => {
    git(cwd, "config", "user.name", "Test");
    git(cwd, "config", "user.email", "test@example.com");
  };
  const remote = join(root, "origin.git");
  const cwd = join(root, "working");
  git(root, "init", "-q", "--bare", "-b", "main", remote);
  git(root, "init", "-q", "-b", "main", cwd);
  identify(cwd);
  writeFileSync(join(cwd, "tracked.txt"), "original\n");
  writeFileSync(join(cwd, ".gitignore"), "*.ignored\n");
  git(cwd, "add", ".");
  git(cwd, "commit", "-qm", "base");
  git(cwd, "remote", "add", "origin", remote);
  git(cwd, "push", "-q", "origin", "main");

  const clone = () => {
    const other = join(root, "other");
    git(root, "clone", "-q", remote, other);
    identify(other);
    return other;
  };
  const preload = join(root, "prompts.cjs");
  writeFileSync(preload, `
    const assert = require("node:assert/strict");
    const { execFileSync } = require("node:child_process");
    const { prompt } = require(process.env.VH_FINAL_TEST_PROMPT);
    const settings = JSON.parse(process.env.VH_FINAL_TEST_SETTINGS);
    Object.defineProperty(process.stdin, "isTTY", { value: true });
    Object.defineProperty(process.stdout, "isTTY", { value: true });

    prompt.input = async (options) => {
      assert.ok(!settings.noMessage);
      assert.equal(options.defaultValue, "auto-comit");
      assert.equal(execFileSync("git", ["diff", "--cached", "--name-only"], { encoding: "utf8" }).trim(), settings.staged);
      console.log("Commit prompt checked");
      return settings.message || "";
    };
    prompt.autocomplete = async (options) => {
      assert.ok(!settings.noBranch);
      assert.equal(options.initialValue, "refs/heads/main");
      assert.ok(options.options.some(({ value }) => value === "refs/remotes/origin/main"));
      const chosen = settings.source ?? options.initialValue;
      assert.ok(options.options.some(({ value }) => value === chosen));
      console.log("Branch prompt checked");
      return chosen;
    };

  `);
  const final = (settings = {}) => run(cwd, process.execPath, ["--require", preload, cli, "git", "final"], {
    VH_FINAL_TEST_PROMPT: prompt,
    VH_FINAL_TEST_SETTINGS: JSON.stringify(settings),
  });
  return { cwd, remote, git, run, clone, final };
}

test("final stages repository changes, defaults to the current branch, and pushes just that branch", (t) => {
  const { cwd, remote, git, final } = fixture(t);
  git(cwd, "branch", "other");
  git(cwd, "push", "-q", "origin", "other");
  const originalOther = git(remote, "rev-parse", "other");
  git(cwd, "switch", "-q", "other");
  git(cwd, "commit", "--allow-empty", "-qm", "local-only other commit");
  git(cwd, "switch", "-q", "main");
  git(cwd, "config", "push.default", "matching");
  rmSync(join(cwd, "tracked.txt"));
  writeFileSync(join(cwd, "new file.txt"), "new\n");
  writeFileSync(join(cwd, "private.ignored"), "ignored\n");

  const result = final({ staged: "new file.txt\ntracked.txt" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Commit prompt checked[\s\S]+Branch prompt checked[\s\S]+Pulling main[\s\S]+Pushing main/);
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "auto-comit");
  assert.equal(git(cwd, "rev-parse", "--abbrev-ref", "@{upstream}"), "origin/main");
  assert.equal(git(remote, "rev-parse", "main"), git(cwd, "rev-parse", "HEAD"));
  assert.equal(git(remote, "rev-parse", "other"), originalOther);
  assert.deepEqual(git(remote, "ls-tree", "--name-only", "main").split("\n"), [".gitignore", "new file.txt"]);
});

test("final can pull a selected remote-tracking branch without changing the push destination", (t) => {
  const { cwd, remote, git, clone, final } = fixture(t);
  git(cwd, "branch", "--set-upstream-to=origin/main");
  const other = clone();
  git(other, "switch", "-qc", "integration");
  writeFileSync(join(other, "incoming.txt"), "from integration\n");
  git(other, "add", ".");
  git(other, "commit", "-qm", "integration work");
  git(other, "push", "-q", "origin", "integration");
  git(cwd, "fetch", "-q", "origin");

  const result = final({ noMessage: true, source: "refs/remotes/origin/integration" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /No changes to commit[\s\S]+Pulling origin\/integration[\s\S]+Pushing main/);
  assert.equal(git(cwd, "branch", "--show-current"), "main");
  assert.equal(git(remote, "rev-parse", "main"), git(remote, "rev-parse", "integration"));
  assert.equal(git(cwd, "rev-parse", "--abbrev-ref", "@{upstream}"), "origin/main");
});

test("final stops after a failed pull and won't stage files with an unfinished merge", (t) => {
  const { cwd, remote, git, clone, final } = fixture(t);
  const other = clone();
  writeFileSync(join(other, "tracked.txt"), "remote change\n");
  git(other, "commit", "-qam", "remote change");
  git(other, "push", "-q");
  const remoteTip = git(remote, "rev-parse", "main");
  git(cwd, "config", "pull.rebase", "false");
  writeFileSync(join(cwd, "tracked.txt"), "local change\n");

  const result = final({ staged: "tracked.txt", message: "local final commit" });
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /CONFLICT/);
  assert.doesNotMatch(result.stdout, /Pushing main/);
  assert.equal(git(remote, "rev-parse", "main"), remoteTip);
  assert.equal(git(cwd, "log", "-1", "--format=%s"), "local final commit");
  assert.equal(existsSync(join(cwd, ".git", "MERGE_HEAD")), true);

  const blocked = final({ noMessage: true, noBranch: true });
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stdout + blocked.stderr, /Finish or abort/);
  assert.notEqual(git(cwd, "ls-files", "-u"), "");
  assert.equal(git(remote, "rev-parse", "main"), remoteTip);
});

test("final stops before the branch picker on commit failure and requires a terminal", (t) => {
  const { cwd, remote, git, run, final } = fixture(t);
  const tip = git(remote, "rev-parse", "main");
  writeFileSync(join(cwd, "new.txt"), "new\n");
  const noninteractive = run(cwd, process.execPath, [cli, "git", "final"]);
  assert.equal(noninteractive.status, 1);
  assert.match(noninteractive.stderr, /Run vh git final in a terminal/);
  assert.equal(git(cwd, "diff", "--cached", "--name-only"), "");

  writeFileSync(join(cwd, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const blocked = final({ staged: "new.txt", noBranch: true });
  assert.notEqual(blocked.status, 0);
  assert.doesNotMatch(blocked.stdout, /Pulling|Pushing|Branch prompt checked/);
  assert.equal(git(cwd, "diff", "--cached", "--name-only"), "new.txt");
  assert.equal(git(remote, "rev-parse", "main"), tip);
});
