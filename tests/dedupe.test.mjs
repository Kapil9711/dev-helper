import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createVH } from "../dist/index.js";

function createMemoryTransport() {
  const batches = [];
  const transport = {
    connected: true,
    async sendBatch(events) {
      batches.push(events);
    },
    async destroy() {},
  };
  return { batches, transportFactory: () => transport };
}

describe("Network status-based deduplication", () => {
  it("keeps different statuses (200 and 400) and replaces same status (200) in queue", async () => {
    const { batches, transportFactory } = createMemoryTransport();

    const vh = createVH({
      appName: "dedupe-test",
      serverUrl: "http://localhost:4317",
      flushIntervalMs: 60_000,
      transportFactory,
    });

    // 1st request: 200
    vh.network.req({ requestId: "req-1", method: "GET", url: "/api/products" });
    vh.network.res({
      requestId: "req-1",
      status: 200,
      body: { version: 1 },
      durationMs: 10,
    });

    // 2nd request: 400 (different status -> must be kept separately)
    vh.network.req({ requestId: "req-2", method: "GET", url: "/api/products" });
    vh.network.res({
      requestId: "req-2",
      status: 400,
      body: { error: "Bad request" },
      durationMs: 15,
    });

    // 3rd request: 200 (same status -> must replace req-1's 200)
    vh.network.req({ requestId: "req-3", method: "GET", url: "/api/products" });
    vh.network.res({
      requestId: "req-3",
      status: 200,
      body: { version: 2 },
      durationMs: 12,
    });

    await vh.flush();

    const sent = batches.flat();
    const responses = sent.filter((e) => e.type === "network:res");
    const requests = sent.filter((e) => e.type === "network:req");

    assert.equal(requests.length, 2);
    assert.equal(responses.length, 2);

    const okRes = responses.find((r) => r.status === 200);
    const badRes = responses.find((r) => r.status === 400);

    assert.ok(okRes);
    assert.ok(badRes);
    assert.deepEqual(okRes.body, { version: 2 });
    assert.deepEqual(badRes.body, { error: "Bad request" });
    assert.equal(vh.network.getStored().length, 2);

    await vh.destroy();
  });

  it("reuses original requestId across flushes when same request + status repeats", async () => {
    const { batches, transportFactory } = createMemoryTransport();

    const vh = createVH({
      appName: "dedupe-flush-test",
      flushIntervalMs: 60_000,
      transportFactory,
    });

    vh.network.req({ requestId: "first-200", method: "POST", url: "/api/login" });
    vh.network.res({ requestId: "first-200", status: 200, body: { ok: 1 } });
    await vh.flush();

    vh.network.req({ requestId: "second-200", method: "POST", url: "/api/login" });
    vh.network.res({ requestId: "second-200", status: 200, body: { ok: 2 } });
    await vh.flush();

    assert.equal(batches.length, 2);
    const secondBatchRes = batches[1].find((e) => e.type === "network:res");
    assert.equal(secondBatchRes.requestId, "first-200");
    assert.deepEqual(secondBatchRes.body, { ok: 2 });

    await vh.destroy();
  });

  it("treats different query params as distinct requests", async () => {
    const { batches, transportFactory } = createMemoryTransport();

    const vh = createVH({
      appName: "dedupe-params-test",
      flushIntervalMs: 60_000,
      transportFactory,
    });

    vh.network.req({
      requestId: "p1",
      method: "GET",
      url: "/api/items",
      params: { page: 1 },
    });
    vh.network.res({ requestId: "p1", status: 200, body: { page: 1 } });

    vh.network.req({
      requestId: "p2",
      method: "GET",
      url: "/api/items",
      params: { page: 2 },
    });
    vh.network.res({ requestId: "p2", status: 200, body: { page: 2 } });

    await vh.flush();

    const responses = batches.flat().filter((e) => e.type === "network:res");
    assert.equal(responses.length, 2);

    await vh.destroy();
  });

  it("separates network errors from HTTP status responses and replaces repeated errors", async () => {
    const { batches, transportFactory } = createMemoryTransport();

    const vh = createVH({
      appName: "dedupe-error-test",
      flushIntervalMs: 60_000,
      transportFactory,
    });

    vh.network.req({ requestId: "e1", method: "GET", url: "/api/health" });
    vh.network.res({ requestId: "e1", error: "ECONNREFUSED" });

    vh.network.req({ requestId: "e2", method: "GET", url: "/api/health" });
    vh.network.res({ requestId: "e2", error: "ETIMEDOUT" });

    vh.network.req({ requestId: "ok1", method: "GET", url: "/api/health" });
    vh.network.res({ requestId: "ok1", status: 200 });

    await vh.flush();

    const responses = batches.flat().filter((e) => e.type === "network:res");
    assert.equal(responses.length, 2);
    const errRes = responses.find((r) => r.error !== undefined);
    assert.equal(errRes.error, "ETIMEDOUT");

    await vh.destroy();
  });

  it("keeps all duplicates when deduplicateNetwork is false", async () => {
    const { batches, transportFactory } = createMemoryTransport();

    const vh = createVH({
      appName: "no-dedupe-test",
      deduplicateNetwork: false,
      flushIntervalMs: 60_000,
      transportFactory,
    });

    vh.network.req({ requestId: "1", method: "GET", url: "/api/ping" });
    vh.network.res({ requestId: "1", status: 200 });
    vh.network.req({ requestId: "2", method: "GET", url: "/api/ping" });
    vh.network.res({ requestId: "2", status: 200 });

    await vh.flush();

    const responses = batches.flat().filter((e) => e.type === "network:res");
    assert.equal(responses.length, 2);

    await vh.destroy();
  });
});
