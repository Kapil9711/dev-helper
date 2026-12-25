/** Exercises keyboard exit choices and existing defaults through real prompts. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { resolve } = require("node:path");
const { test } = require("node:test");

const helper = resolve(__dirname, "../dist/shared/helpers/prompt/prompt.js");
const choices = [{ value: "continue", label: "Continue" }];

function runPrompt(method, options, keys) {
  return spawnSync(process.execPath, ["-e", `
    const { prompt } = require(process.argv[1]);
    prompt[process.argv[2]](JSON.parse(process.argv[3])).then(value => {
      console.log("RESULT", value);
    });
  `, helper, method, JSON.stringify({ message: "Choose", ...options })], {
    input: keys,
    encoding: "utf8",
    timeout: 5000,
  });
}

test("exit choices cancel terminal prompts without returning a selection", () => {
  for (const [method, options, keys] of [
    ["select", { options: choices }, "\x1b[A\r"],
    ["autocomplete", { options: choices }, "Exit\r"],
    ["multiselect", { options: choices, initialValues: ["continue"] }, "\x1b[B \r"],
    ["confirm", { initialValue: false }, "\r"],
    ["input", {}, "\x1b"],
  ]) {
    const result = runPrompt(method, options, keys);
    assert.equal(result.status, 0, method + result.stderr);
    assert.match(result.stdout, /Operation cancelled\./, method);
    assert.doesNotMatch(result.stdout, /RESULT/, method);
  }
});

test("the existing selection default and literal text still work", () => {
  const select = runPrompt("select", { options: choices }, "\r");
  assert.equal(select.status, 0, select.stderr);
  assert.match(select.stdout, /RESULT continue/);

  const input = runPrompt("input", {}, "exit\r");
  assert.equal(input.status, 0, input.stderr);
  assert.match(input.stdout, /RESULT exit/);
});


test("autocomplete preserves a default choice with an empty value", () => {
  const result = runPrompt("autocomplete", {
    options: [{ value: "", label: "Use the default" }, ...choices],
  }, "\r");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /RESULT \r?\n/);
  assert.doesNotMatch(result.stdout, /Operation cancelled/);
});
