/** Checks the compiled writer's output and character delay behavior. */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Writer } = require("../dist/shared/ui/writer/index.js");

test("writer preserves output and applies the default, explicit, and zero delays", async (t) => {
  const writer = new Writer();
  const delays = [];
  const schedule = t.mock.method(global, "setTimeout", (callback, delay) => {
    delays.push(delay);
    queueMicrotask(callback);
  });
  const stdout = t.mock.method(process.stdout, "write", () => true);

  await writer.writeln("A B");
  await writer.write("C", 10);
  await writer.write(" D", 0);
  await writer.writeln("");

  assert.equal(stdout.mock.calls.map(({ arguments: [text] }) => text).join(""), "A B\nC D\n");
  assert.deepEqual(delays, [8, 8, 10]);
  assert.equal(schedule.mock.callCount(), 3);
});
