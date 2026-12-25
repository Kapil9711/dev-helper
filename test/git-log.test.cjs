/** Checks the built history command against native Git in a temporary repository. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

test("log combines formatting, count, author and date filters", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "vh-git-log-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, args, dates = {}) => spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", ...dates },
    timeout: 10000,
  });
  const git = (args, dates) => {
    const result = run("git", args, dates);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  git(["init", "-q", "-b", "main"]);
  for (const [author, date] of [["Ada Lovelace", "2020-01-01T00:00:00Z"], ["Grace Hopper", "2020-02-01T00:00:00Z"]]) {
    git(["-c", `user.name=${author}`, "-c", "user.email=test@example.com",
      "commit", "--allow-empty", "-qm", author], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
  }

  for (const flags of [
    [],
    ["--oneline", "--graph", "--decorate", "-n", "1"],
    ["--oneline", "--author=Ada Lovelace", "--since=2019-01-01"],
    ["--oneline", "--since=2020-01-15"],
    ["-n", "0"],
    ["--author=missing author"],
  ]) {
    const result = run(process.execPath, [cli, "git", "log", ...flags]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, git(["log", ...flags]));
  }

  const invalid = run(process.execPath, [cli, "git", "log", "-n", "1.5"]);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Invalid commit count/);

  const json = run(process.execPath, [cli, "git", "log", "--oneline", "-n", "1", "--json"]);
  assert.equal(json.status, 0, json.stderr);
  assert.match(json.stdout, /stdout: '[a-f0-9]+ Grace Hopper/);
});
