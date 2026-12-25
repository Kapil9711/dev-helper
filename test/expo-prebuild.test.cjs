/** Verifies prebuild flags and clean confirmation without generating native files. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { delimiter, join, resolve } = require("node:path");
const { test } = require("node:test");

const cli = resolve(__dirname, "../dist/bin/index.js");

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "vh-expo-prebuild-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, "mobile");
  const cwd = join(project, "src");
  const bin = join(root, "bin");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(bin);
  mkdirSync(join(project, ".vh"));
  writeFileSync(join(project, ".vh", "expo.json"), '{"runner":"yarn"}');
  writeFileSync(join(project, "package.json"), JSON.stringify({
    name: "mobile",
    dependencies: { expo: "*", react: "*", "react-native": "*" },
    devDependencies: { react: "*", "@example/tools": "*" },
  }));

  const runner = join(root, "runner.cjs");
  writeFileSync(runner, 'console.log(JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));');
  writeFileSync(join(bin, "yarn"), '#!/bin/sh\nexec "$VH_TEST_NODE" "$VH_TEST_RUNNER" "$@"\n', { mode: 0o755 });
  writeFileSync(join(bin, "npx"), "#!/bin/sh\nexit 99\n", { mode: 0o755 });

  const prebuild = (...args) => spawnSync(process.execPath, [cli, "expo", "prebuild", ...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      VH_TEST_NODE: process.execPath,
      VH_TEST_RUNNER: runner,
    },
    timeout: 5000,
  });
  return { prebuild, project };
}

test("prebuild forwards native options using the saved runner from the project root", (t) => {
  const { prebuild, project } = fixture(t);
  const result = prebuild("-p", "ios", "--no-install", "--npm",
    "--template", "./templates/native app.tgz", "--skip-dependency-update", "react-native, react");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    cwd: realpathSync(project),
    args: ["expo", "prebuild", "--platform", "ios", "--no-install", "--npm",
      "--template", "./templates/native app.tgz", "--skip-dependency-update", "react-native,react"],
  });

  const keep = prebuild("--skip-dependency-update", "-p", "all");
  assert.equal(keep.status, 0, keep.stderr);
  assert.deepEqual(JSON.parse(keep.stdout).args, [
    "expo", "prebuild", "--platform", "all", "--skip-dependency-update", "expo,react,react-native,@example/tools",
  ]);

  const defaults = prebuild();
  assert.equal(defaults.status, 0, defaults.stderr);
  assert.deepEqual(JSON.parse(defaults.stdout).args, ["expo", "prebuild"]);
  assert.equal(existsSync(join(project, "ios")), false);
});

test("prebuild rejects invalid options and requires confirmation before supplying --clean", (t) => {
  const { prebuild } = fixture(t);
  for (const [args, expected] of [
    [["--clean", "-p", "android"], /Clean prebuild requires confirmation/],
    [["--yes"], /Use --yes only with --clean/],
    [["--platform", "web"], /Allowed choices/],
    [["--template", " "], /Specify a template/],
    [["--skip-dependency-update", ",,"], /Supply comma-separated package names/],
  ]) {
    const result = prebuild(...args);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, expected);
  }

  const confirmed = prebuild("--clean", "--yes", "-p", "android");
  assert.equal(confirmed.status, 0, confirmed.stderr);
  assert.deepEqual(JSON.parse(confirmed.stdout).args, ["expo", "prebuild", "--clean", "--platform", "android"]);
});
