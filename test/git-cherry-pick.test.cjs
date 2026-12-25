/** Exercises single-commit selection and recovery in temporary repositories. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-cherry-pick-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args, { input, env } = {}) => spawnSync(command, args, {
    cwd,
    input,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", GIT_EDITOR: "true", ...env },
    timeout: 10000,
  });
  const git = (...args) => {
    const result = run("git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const commit = (file, contents, subject) => {
    writeFileSync(join(cwd, file), contents + "\n");
    git("add", file);
    git("commit", "-qm", subject);
  };
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  commit("base.txt", "base", "base");
  return {
    cwd, git, commit, run,
    pick: (...args) => run(process.execPath, [cli, "git", "cherry-pick", ...args]),
  };
}

test("cherry-pick copies just the selected commit onto the current branch", (t) => {
  const { cwd, git, commit, pick } = fixture(t);
  const base = git("rev-parse", "HEAD");
  git("switch", "-qc", "feature");
  commit("first.txt", "omit", "first feature commit");
  commit("second.txt", "include", "second feature commit");
  const tip = git("rev-parse", "HEAD");
  git("switch", "-q", "main");

  assert.equal(pick().status, 1);
  assert.equal(pick("main..feature", "--json").status, 1);
  assert.equal(git("rev-parse", "HEAD"), base);

  const picked = pick("feature", "--json");
  assert.equal(picked.status, 0, picked.stdout + picked.stderr);
  assert.equal(git("branch", "--show-current"), "main");
  assert.equal(git("rev-parse", "HEAD^"), base);
  assert.notEqual(git("rev-parse", "HEAD"), tip);
  assert.equal(git("rev-parse", "feature"), tip);
  assert.equal(git("log", "-1", "--format=%s"), "second feature commit");
  assert.equal(existsSync(join(cwd, "first.txt")), false);
  assert.equal(readFileSync(join(cwd, "second.txt"), "utf8"), "include\n");
});

test("a conflicted cherry-pick can abort or continue after staging a resolution", (t) => {
  const { cwd, git, commit, pick } = fixture(t);
  git("switch", "-qc", "feature");
  commit("base.txt", "feature", "feature change");
  git("switch", "-q", "main");
  commit("base.txt", "main", "main change");
  const previous = git("rev-parse", "HEAD");

  const conflict = pick("feature");
  assert.equal(conflict.status, 1);
  assert.match(conflict.stdout + conflict.stderr, /CONFLICT/);
  assert.equal(pick("--abort", "feature").status, 1);
  assert.equal(pick("--abort").status, 0);
  assert.equal(git("rev-parse", "HEAD"), previous);
  assert.equal(git("show", "HEAD:base.txt"), "main");

  assert.equal(pick("feature").status, 1);
  writeFileSync(join(cwd, "base.txt"), "resolved\n");
  git("add", "base.txt");
  const continued = pick("--continue");
  assert.equal(continued.status, 0, continued.stdout + continued.stderr);
  assert.equal(git("rev-parse", "HEAD^"), previous);
  assert.equal(git("show", "HEAD:base.txt"), "resolved");
  assert.notEqual(pick("--continue").status, 0);
});

test("copying file snapshots stays in the working tree and protects local changes", (t) => {
  const { cwd, git, commit, pick } = fixture(t);
  git("switch", "-qc", "source");
  commit("base.txt", "source snapshot", "modify existing file");
  commit("copy me.txt", "new snapshot", "add selected file");
  git("switch", "-q", "main");
  const tip = git("rev-parse", "HEAD");

  assert.equal(pick("source", "--file", "base.txt").status, 0);
  assert.equal(readFileSync(join(cwd, "base.txt"), "utf8"), "source snapshot\n");
  assert.equal(pick("source", "--file", "copy me.txt", "--json").status, 0);
  assert.equal(readFileSync(join(cwd, "copy me.txt"), "utf8"), "new snapshot\n");
  assert.equal(pick("source", "--file", "missing.txt", "--json").status, 1);
  assert.equal(pick("source", "--file", "../outside.txt", "--json").status, 1);

  writeFileSync(join(cwd, "base.txt"), "keep local edits\n");
  const blocked = pick("source", "--file", "base.txt", "--json");
  assert.equal(blocked.status, 1);
  assert.match(blocked.stdout, /local changes/);
  assert.equal(readFileSync(join(cwd, "base.txt"), "utf8"), "keep local edits\n");
  assert.equal(git("diff", "--cached", "--name-only"), "");
  assert.equal(git("rev-parse", "HEAD"), tip);
});

test("file patch mode applies only accepted hunks and keeps local edits elsewhere", (t) => {
  const { cwd, git, commit, run, pick } = fixture(t);
  const file = "notes.txt";
  const middle = Array.from({ length: 12 }, (_, i) => `middle ${i}`).join("\n");
  commit(file, `old first\n${middle}\nold last`, "original notes");
  git("switch", "-qc", "source");
  commit(file, `new first\n${middle}\nnew last`, "source notes");
  git("switch", "-q", "main");
  const tip = git("rev-parse", "HEAD");
  const working = join(cwd, file);
  writeFileSync(working, `old first\n${middle}\nlocal last\n`);

  const selected = run(process.execPath, [cli, "git", "cherry-pick", "source", "--file", file, "--patch"], {
    input: "y\nn\n",
  });
  assert.equal(selected.status, 0, selected.stdout + selected.stderr);
  assert.match(selected.stdout, /Apply this hunk to worktree/);
  assert.equal(readFileSync(working, "utf8"), `new first\n${middle}\nlocal last\n`);
  assert.equal(git("diff", "--cached", "--name-only"), "");
  assert.equal(git("rev-parse", "HEAD"), tip);
  assert.equal(pick("source", "--file", file, "-p", "--json").status, 1);
});

test("file patch mode can edit an addition to copy only selected content", (t) => {
  const { cwd, git, commit, run } = fixture(t);
  git("switch", "-qc", "source");
  commit("new.txt", "copy this line\nskip this line", "new file");
  git("switch", "-q", "main");
  const editor = join(cwd, "edit-patch.cjs");
  writeFileSync(editor, `
const fs = require("node:fs");
const file = process.argv[2];
const patch = fs.readFileSync(file, "utf8");
if (!patch.includes("+skip this line")) process.exit(1);
fs.writeFileSync(file, patch.replace(/^\\+skip this line\\r?\\n/m, ""));
`);
  const picked = run(process.execPath, [cli, "git", "cherry-pick", "source", "--file", "new.txt", "-p"], {
    input: "e\nq\n",
    env: { GIT_EDITOR: `"${process.execPath}" "${editor}"` },
  });
  assert.equal(picked.status, 0, picked.stdout + picked.stderr);
  assert.equal(readFileSync(join(cwd, "new.txt"), "utf8"), "copy this line\n");
  assert.equal(git("diff", "--cached", "--name-only"), "");
});

test("the commit picker can scope history to a different local or remote-tracking branch", (t) => {
  const { git, commit, run } = fixture(t);
  git("switch", "-qc", "source");
  commit("source.txt", "from source", "source branch commit");
  git("update-ref", "refs/remotes/origin/source", "HEAD");
  git("switch", "-q", "main");
  commit("current.txt", "from main", "main branch commit");

  const service = resolve(__dirname, "../dist/features/git/git.service.js");
  const subjects = (ref) => {
    const result = run(process.execPath, ["-e", `
      const { gitCommandService } = require(process.argv[1]);
      gitCommandService.listRecentCommits(process.argv[2]).then(
        commits => console.log(JSON.stringify(commits.map(commit => commit.subject)))
      );
    `, service, ref]);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  assert.deepEqual(subjects("refs/heads/source"), ["source branch commit", "base"]);
  assert.deepEqual(subjects("refs/remotes/origin/source"), ["source branch commit", "base"]);
  assert.deepEqual(subjects("HEAD"), ["main branch commit", "base"]);
});
