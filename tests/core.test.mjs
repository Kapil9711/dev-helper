import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createVH } from "../dist/index.js";

describe("Core client behavior & bug fixes", () => {
  it("returns a safe no-op client when isDisabled is true even with empty config", async () => {
    const vh = createVH({
      appName: "",
      serverUrl: "",
      isDisabled: true,
    });

    vh.log.info("ignored");
    vh.network.req({ requestId: "1", method: "GET", url: "/ignored" });
    vh.network.res({ requestId: "1", status: 200 });
    const end = vh.network.start({ method: "GET", url: "/ignored" });
    end({ status: 200 });

    const originalFetch = async () => new Response("ok");
    assert.equal(vh.network.wrapFetch(originalFetch), originalFetch);
    assert.deepEqual(vh.network.getStored(), []);

    await vh.flush();
    await vh.destroy();
  });

  it("throws validation errors when enabled with invalid appName or serverUrl", () => {
    assert.throws(() => createVH({ appName: "   " }), /appName is required/);
    assert.throws(
      () => createVH({ appName: "app", serverUrl: "ftp://invalid" }),
      /serverUrl/,
    );
  });

  it("handles circular references and Error instances in log data without crashing", async () => {
    const batches = [];
    const vh = createVH({
      appName: "circular-test",
      showConsoleOnLog: false,
      flushIntervalMs: 60_000,
      transportFactory: () => ({
        async sendBatch(events) {
          batches.push(events);
        },
        async destroy() {},
      }),
    });

    const circular = { name: "node" };
    circular.self = circular;

    vh.log.error("Unhandled failure", {
      circular,
      err: new Error("Boom"),
    });

    await vh.flush();
    const logs = batches.flat().filter((e) => e.type === "log");
    assert.equal(logs.length, 1);
    assert.equal(typeof logs[0].fingerprint, "string");
    assert.equal(logs[0].fingerprint.length, 64);

    await vh.destroy();
  });

  it("awaits in-flight flush when flush() is called concurrently", async () => {
    let resolveSend;
    const batches = [];

    const vh = createVH({
      appName: "concurrent-flush",
      showConsoleOnLog: false,
      maxBatchSize: 1,
      flushIntervalMs: 60_000,
      transportFactory: () => ({
        async sendBatch(events) {
          if (!resolveSend) {
            await new Promise((resolve) => {
              resolveSend = resolve;
            });
          }
          batches.push(events);
        },
        async destroy() {},
      }),
    });

    // Triggers automatic flush via maxBatchSize: 1
    vh.log.info("first");
    await new Promise((r) => setTimeout(r, 20));

    let flushResolved = false;
    const flushPromise = vh.flush().then(() => {
      flushResolved = true;
    });

    // Must not resolve while the first sendBatch is still pending
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(flushResolved, false);

    resolveSend();
    await flushPromise;
    assert.equal(flushResolved, true);
    assert.equal(batches.flat().length, 1);

    await vh.destroy();
  });

  it("throws when logging after destroy()", async () => {
    const vh = createVH({
      appName: "destroy-test",
      showConsoleOnLog: false,
      transportFactory: () => ({
        async sendBatch() {},
        async destroy() {},
      }),
    });

    await vh.destroy();

    assert.throws(() => vh.log.info("after destroy"), /destroyed/);
    assert.throws(
      () => vh.network.req({ requestId: "1", method: "GET", url: "/x" }),
      /destroyed/,
    );
  });
});
