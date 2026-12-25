/** Verifies that the built npm bin can be launched directly from a shell. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { resolve } = require("node:path");
const { test } = require("node:test");

test("the built vh executable runs through its shebang", () => {
  const entryPoint = resolve(__dirname, "../dist/bin/index.js");
  const result = spawnSync(entryPoint, ["--version"], {
    encoding: "utf8",
    timeout: 5000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout.trim(), /^\d+\.\d+\.\d+$/);
});
