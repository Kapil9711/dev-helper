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

describe("Easy network & console helpers", () => {
  it("network.start() auto-generates requestId and durationMs", async () => {
    const { batches, transportFactory } = createMemoryTransport();
    const vh = createVH({
      appName: "start-helper",
      flushIntervalMs: 60_000,
      transportFactory,
    });

    const end = vh.network.start({ method: "POST", url: "/api/orders" });
    end({ status: 201, body: { id: 42 } });

    await vh.flush();

    const events = batches.flat();
    assert.equal(events.length, 2);
    assert.equal(events[0].type, "network:req");
    assert.equal(events[1].type, "network:res");
    assert.equal(events[0].requestId, events[1].requestId);
    assert.equal(typeof events[1].durationMs, "number");
    assert.equal(events[1].status, 201);

    await vh.destroy();
  });

  it("network.wrapFetch() captures success, JSON body, and network failures", async () => {
    const { batches, transportFactory } = createMemoryTransport();
    const vh = createVH({
      appName: "fetch-helper",
      flushIntervalMs: 60_000,
      transportFactory,
    });

    const mockFetch = async (input) => {
      const url = typeof input === "string" ? input : String(input);
      if (url.includes("fail")) {
        throw new Error("Socket hang up");
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        statusText: "OK",
        headers: { "content-type": "application/json" },
      });
    };

    const wrappedFetch = vh.network.wrapFetch(mockFetch);

    const res = await wrappedFetch("https://api.example.com/users", {
      method: "POST",
      body: JSON.stringify({ name: "Alice" }),
    });
    assert.equal(res.status, 200);
    // Caller can still read the response body normally
    assert.deepEqual(await res.json(), { ok: true });

    await assert.rejects(
      () => wrappedFetch("https://api.example.com/fail"),
      /Socket hang up/,
    );

    await vh.flush();

    const responses = batches.flat().filter((e) => e.type === "network:res");
    assert.equal(responses.length, 2);
    assert.equal(responses[0].status, 200);
    assert.deepEqual(responses[0].body, { ok: true });
    assert.equal(responses[1].error, "Socket hang up");

    await vh.destroy();
  });

  it("network.attachAxios() captures fulfilled and rejected responses and ejects cleanly", async () => {
    const { batches, transportFactory } = createMemoryTransport();
    const vh = createVH({
      appName: "axios-helper",
      flushIntervalMs: 60_000,
      transportFactory,
    });

    const reqHandlers = [];
    const resHandlers = [];
    const fakeAxios = {
      interceptors: {
        request: {
          use(onFulfilled) {
            reqHandlers.push(onFulfilled);
            return reqHandlers.length - 1;
          },
          eject(id) {
            reqHandlers[id] = null;
          },
        },
        response: {
          use(onFulfilled, onRejected) {
            resHandlers.push({ onFulfilled, onRejected });
            return resHandlers.length - 1;
          },
          eject(id) {
            resHandlers[id] = null;
          },
        },
      },
    };

    const eject = vh.network.attachAxios(fakeAxios);

    // Simulate fulfilled request
    const cfg1 = await reqHandlers[0]({
      baseURL: "https://api.example.com",
      url: "/profile",
      method: "get",
    });
    await resHandlers[0].onFulfilled({
      status: 200,
      statusText: "OK",
      data: { user: "bob" },
      config: cfg1,
    });

    // Simulate 404 rejected response
    const cfg2 = await reqHandlers[0]({
      baseURL: "https://api.example.com",
      url: "/missing",
      method: "get",
    });
    await assert.rejects(() =>
      resHandlers[0].onRejected({
        message: "Request failed with status code 404",
        config: cfg2,
        response: {
          status: 404,
          statusText: "Not Found",
          data: { error: "Not found" },
        },
      }),
    );

    eject();
    assert.equal(reqHandlers[0], null);
    assert.equal(resHandlers[0], null);

    await vh.flush();
    const responses = batches.flat().filter((e) => e.type === "network:res");
    assert.equal(responses.length, 2);
    assert.equal(responses[0].url, "https://api.example.com/profile");
    assert.equal(responses[0].status, 200);
    assert.equal(responses[1].status, 404);
    assert.equal(responses[1].error, "Request failed with status code 404");

    await vh.destroy();
  });

  it("interceptConsole() forwards console calls without infinite recursion and restores", async () => {
    const { batches, transportFactory } = createMemoryTransport();
    const vh = createVH({
      appName: "console-helper",
      showConsoleOnLog: true,
      flushIntervalMs: 60_000,
      transportFactory,
    });

    const originalLog = console.log;
    const restore = vh.interceptConsole({ levels: ["log", "error"] });

    console.log("User signed in", { userId: 7 });
    console.error(new Error("Payment failed"));

    restore();
    assert.equal(console.log, originalLog);

    await vh.flush();
    const logs = batches.flat().filter((e) => e.type === "log");
    assert.equal(logs.length, 2);
    assert.equal(logs[0].level, "info");
    assert.equal(logs[0].message, "User signed in");
    assert.deepEqual(logs[0].data, { userId: 7 });
    assert.equal(logs[1].level, "error");
    assert.equal(logs[1].message, "Payment failed");

    await vh.destroy();
  });
});
