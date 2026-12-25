/** Compares the compiled show command with native Git. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

test("show handles commits, file contents, summaries, and Git errors", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-show-"));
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
  const show = (...args) => run(process.execPath, [cli, "git", "show", ...args]);

  git("init", "-q", "-b", "main");
  const name = "file name.txt";
  const contents = "  committed contents  \n";
  writeFileSync(join(cwd, name), contents);
  writeFileSync(join(cwd, "empty.txt"), "");
  git("add", "--", name, "empty.txt");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "initial");
  writeFileSync(join(cwd, name), "working copy\n");

  for (const args of [[], ["HEAD"], ["HEAD", "--stat"], [`HEAD:${name}`], ["HEAD:empty.txt"]]) {
    const result = show(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, git("show", ...args));
  }
  assert.equal(show(`HEAD:${name}`).stdout, contents);

  const missing = show("HEAD:missing.txt");
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /missing\.txt/);

  const json = show(`HEAD:${name}`, "--json");
  assert.equal(json.status, 0, json.stderr);
  assert.ok(json.stdout.includes("  committed contents  \\n"));
});

test("the revision picker loads commit metadata and handles empty history", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-show-picker-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args) => spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_DATE: "2020-04-03T12:34:56+05:30",
      GIT_COMMITTER_DATE: "2020-04-03T12:34:56+05:30",
    },
    timeout: 10000,
  });
  const service = resolve(__dirname, "../dist/features/git/git.service.js");
  const list = () => {
    const result = run(process.execPath, ["-e",
      "require(process.argv[1]).gitCommandService.listRecentCommits().then(result => console.log(JSON.stringify(result)))",
      service]);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  assert.equal(list().success, false);
  assert.equal(run("git", ["init", "-q", "-b", "main"]).status, 0);
  assert.deepEqual(list(), []);
  const commit = run("git", ["-c", "user.name=Ada Lovelace", "-c", "user.email=test@example.com",
    "commit", "--allow-empty", "-qm", "A subject with | punctuation"]);
  assert.equal(commit.status, 0, commit.stderr);

  const [entry] = list();
  assert.equal(entry.hash, run("git", ["rev-parse", "HEAD"]).stdout.trim());
  assert.ok(entry.hash.startsWith(entry.shortHash));
  assert.equal(entry.subject, "A subject with | punctuation");
  assert.equal(entry.author, "Ada Lovelace");
  assert.equal(entry.date, "2020-04-03 12:34:56 +0530");
});
