/** Verifies CLI passthrough, piping, and failures with a local GitHub CLI stand-in. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { delimiter, join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t, { installed = true } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "vh-gh-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const runner = join(cwd, "gh-fixture.cjs");
  writeFileSync(runner, `
    const fs = require("node:fs");
    const args = process.argv.slice(2);
    if (args[0] === "fail") {
      process.stderr.write("GitHub CLI error\\n");
      process.exitCode = 4;
    } else {
      const input = fs.readFileSync(0, "utf8");
      console.log(JSON.stringify({ args, input, context: process.env.VH_GH_TEST_CONTEXT }));
    }
  `);
  if (installed) writeFileSync(join(cwd, "gh"), '#!/bin/sh\nexec "$VH_GH_TEST_NODE" "$VH_GH_TEST_RUNNER" "$@"\n', { mode: 0o755 });
  return (args, input = "", env = {}) => spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
    input,
    env: {
      ...process.env,
      PATH: installed ? `${cwd}${delimiter}${process.env.PATH}` : cwd,
      VH_GH_TEST_NODE: process.execPath,
      VH_GH_TEST_RUNNER: runner,
      VH_GH_TEST_CONTEXT: "inherited",
      ...env,
    },
    timeout: 10000,
  });
}

test("vh gh preserves raw flags, separators, input and native output for scripts", (t) => {
  const vh = fixture(t);
  const args = ["api", "--method", "POST", "--input", "-", "--jq", ".data[] | .name", "--", "graphql"];
  const input = '{"query":"query { viewer { login } }"}\n';
  const result = vh(["gh", ...args], input);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout), { args, input, context: "inherited" });

  for (const flag of ["--help", "--version"]) {
    const native = vh(["gh", flag]);
    assert.equal(native.status, 0, native.stderr);
    assert.deepEqual(JSON.parse(native.stdout).args, [flag]);
  }

  const version = vh(["--version"]);
  assert.equal(version.status, 0, version.stderr);
  assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);
  const help = vh(["--help"]);
  assert.match(help.stdout, /gh \[command\.\.\.\]/);
});

test("vh gh uses native help without a terminal and forwards errors and exit status", (t) => {
  const vh = fixture(t);
  const help = vh(["gh"]);
  assert.equal(help.status, 0, help.stderr);
  assert.deepEqual(JSON.parse(help.stdout).args, ["--help"]);

  const failed = vh(["gh", "fail"]);
  assert.equal(failed.status, 4);
  assert.equal(failed.stdout, "");
  assert.equal(failed.stderr, "GitHub CLI error\n");
});

test("vh gh reports a missing installation without printing to stdout", (t) => {
  const vh = fixture(t, { installed: false });
  const result = vh(["gh", "--version"]);
  assert.equal(result.status, 127);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /GitHub CLI \(gh\) was not found on PATH/);
});

test("vh gh forwards auth operations and native flags without handling credentials", (t) => {
  const vh = fixture(t);
  for (const args of [
    ["auth", "login", "--hostname", "example.com", "-s", "read:org,repo"],
    ["auth", "logout", "--hostname", "example.com", "--no-revoke"],
    ["auth", "status"],
    ["auth", "switch", "--hostname", "example.com", "--user", "example-user"],
    ["auth", "token", "--hostname", "example.com"],
    ["auth", "refresh", "-s", "read:org"],
  ]) {
    const result = vh(["gh", ...args]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).args, args);
  }

  const help = vh(["gh", "auth"]);
  assert.equal(help.status, 0, help.stderr);
  assert.deepEqual(JSON.parse(help.stdout).args, ["auth", "--help"]);
});

test("vh gh config forwards settings and uses native help without a terminal", (t) => {
  const vh = fixture(t);
  for (const args of [
    ["config", "get", "editor"],
    ["config", "set", "editor", "code --wait"],
    ["config", "get", "git_protocol", "--host", "example.com"],
    ["config", "set", "--host", "example.com", "--", "git_protocol", "ssh"],
    ["config", "list", "--host", "example.com"],
    ["config", "clear-cache"],
  ]) {
    const result = vh(["gh", ...args]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).args, args);
  }

  const help = vh(["gh", "config"]);
  assert.equal(help.status, 0, help.stderr);
  assert.deepEqual(JSON.parse(help.stdout).args, ["config", "--help"]);
});

test("vh gh forwards alias, extension, and environment commands", (t) => {
  const vh = fixture(t);
  for (const args of [
    ["alias", "set", "open-prs", "pr list --state open"],
    ["alias", "list"],
    ["alias", "delete", "open-prs"],
    ["alias", "import", "aliases file.yml"],
    ["extension", "install", "example/gh-tool"],
    ["extension", "list"],
    ["extension", "upgrade", "--all", "--dry-run"],
    ["extension", "upgrade", "gh-tool", "--dry-run"],
    ["extension", "remove", "gh-tool"],
    ["extension", "create", "gh-tool"],
    ["environment"],
  ]) {
    const result = vh(["gh", ...args]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).args, args);
  }

  for (const group of ["alias", "extension"]) {
    const help = vh(["gh", group]);
    assert.equal(help.status, 0, help.stderr);
    assert.deepEqual(JSON.parse(help.stdout).args, [group, "--help"]);
  }

  const input = "open-prs: pr list --state open\n";
  const imported = vh(["gh", "alias", "import", "-"], input);
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(JSON.parse(imported.stdout).input, input);
});
