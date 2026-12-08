import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createLogsDatabase, type LogsDatabase } from "./logs.database.js";

describe("logs.database status-based network storage", () => {
  let tempDir: string;
  let originalDbPath: string | undefined;
  let db: LogsDatabase;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "vh-logs-db-test-"));
    originalDbPath = process.env.VH_DB_PATH;
    process.env.VH_DB_PATH = join(tempDir, "test.sqlite");
    db = createLogsDatabase();
  });

  afterEach(() => {
    db.close();
    if (originalDbPath === undefined) {
      delete process.env.VH_DB_PATH;
    } else {
      process.env.VH_DB_PATH = originalDbPath;
    }
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("replaces same request + same status across different requestIds while keeping different statuses", () => {
    db.ingestBatch([
      {
        eventId: "e1",
        appName: "web",
        timestamp: 1000,
        type: "network:req",
        requestId: "req-200-a",
        method: "GET",
        url: "/api/products",
      },
      {
        eventId: "e2",
        appName: "web",
        timestamp: 1010,
        type: "network:res",
        requestId: "req-200-a",
        method: "GET",
        url: "/api/products",
        status: 200,
        body: { version: 1 },
        durationMs: 10,
      },
      {
        eventId: "e3",
        appName: "web",
        timestamp: 2000,
        type: "network:req",
        requestId: "req-400",
        method: "GET",
        url: "/api/products",
      },
      {
        eventId: "e4",
        appName: "web",
        timestamp: 2020,
        type: "network:res",
        requestId: "req-400",
        method: "GET",
        url: "/api/products",
        status: 400,
        body: { error: "Bad request" },
        durationMs: 20,
      },
      {
        eventId: "e5",
        appName: "web",
        timestamp: 3000,
        type: "network:req",
        requestId: "req-200-b",
        method: "GET",
        url: "/api/products",
      },
      {
        eventId: "e6",
        appName: "web",
        timestamp: 3015,
        type: "network:res",
        requestId: "req-200-b",
        method: "GET",
        url: "/api/products",
        status: 200,
        body: { version: 2 },
        durationMs: 15,
      },
    ]);

    const details = db.listNetworkRequestDetails({ appName: "web" });
    assert.equal(details.length, 2);

    const okRow = details.find((d) => d.status === 200);
    const badRow = details.find((d) => d.status === 400);

    assert.ok(okRow);
    assert.ok(badRow);
    assert.equal(okRow.request_id, "req-200-b");
    assert.deepEqual(JSON.parse(okRow.response_body_json!), { version: 2 });
    assert.deepEqual(JSON.parse(badRow.response_body_json!), {
      error: "Bad request",
    });

    const summary = db.listNetworkRequests({ appName: "web" });
    assert.equal(summary.length, 1);
    assert.equal(summary[0]?.count, 3);
  });

  it("overwrites stale response body/headers when reusing the same requestId", () => {
    db.ingestBatch([
      {
        eventId: "r1",
        appName: "web",
        timestamp: 1000,
        type: "network:req",
        requestId: "shared-id",
        method: "POST",
        url: "/api/session",
      },
      {
        eventId: "r2",
        appName: "web",
        timestamp: 1010,
        type: "network:res",
        requestId: "shared-id",
        method: "POST",
        url: "/api/session",
        status: 200,
        headers: { "x-old": "1" },
        body: { token: "old" },
        durationMs: 10,
      },
    ]);

    db.ingestBatch([
      {
        eventId: "r3",
        appName: "web",
        timestamp: 2000,
        type: "network:req",
        requestId: "shared-id",
        method: "POST",
        url: "/api/session",
      },
      {
        eventId: "r4",
        appName: "web",
        timestamp: 2025,
        type: "network:res",
        requestId: "shared-id",
        method: "POST",
        url: "/api/session",
        status: 200,
        durationMs: 25,
      },
    ]);

    const details = db.listNetworkRequestDetails({ appName: "web" });
    assert.equal(details.length, 1);
    assert.equal(details[0]?.response_body_json, null);
    assert.equal(details[0]?.response_headers_json, null);
    assert.equal(details[0]?.duration_ms, 25);

    const summary = db.listNetworkRequests({ appName: "web" });
    assert.equal(summary[0]?.count, 2);
  });

  it("keeps requests with different query params separate", () => {
    db.ingestBatch([
      {
        eventId: "p1",
        appName: "web",
        timestamp: 1000,
        type: "network:req",
        requestId: "page-1",
        method: "GET",
        url: "/api/items",
        params: { page: 1 },
      },
      {
        eventId: "p2",
        appName: "web",
        timestamp: 1010,
        type: "network:res",
        requestId: "page-1",
        status: 200,
      },
      {
        eventId: "p3",
        appName: "web",
        timestamp: 2000,
        type: "network:req",
        requestId: "page-2",
        method: "GET",
        url: "/api/items",
        params: { page: 2 },
      },
      {
        eventId: "p4",
        appName: "web",
        timestamp: 2010,
        type: "network:res",
        requestId: "page-2",
        status: 200,
      },
    ]);

    const details = db.listNetworkRequestDetails({ appName: "web" });
    assert.equal(details.length, 2);
  });

  it("separates network errors from HTTP statuses and replaces repeated errors", () => {
    db.ingestBatch([
      {
        eventId: "n1",
        appName: "web",
        timestamp: 1000,
        type: "network:req",
        requestId: "err-1",
        method: "GET",
        url: "/api/health",
      },
      {
        eventId: "n2",
        appName: "web",
        timestamp: 1010,
        type: "network:res",
        requestId: "err-1",
        error: "ECONNREFUSED",
      },
      {
        eventId: "n3",
        appName: "web",
        timestamp: 2000,
        type: "network:req",
        requestId: "err-2",
        method: "GET",
        url: "/api/health",
      },
      {
        eventId: "n4",
        appName: "web",
        timestamp: 2010,
        type: "network:res",
        requestId: "err-2",
        error: "ETIMEDOUT",
      },
      {
        eventId: "n5",
        appName: "web",
        timestamp: 3000,
        type: "network:req",
        requestId: "ok-1",
        method: "GET",
        url: "/api/health",
      },
      {
        eventId: "n6",
        appName: "web",
        timestamp: 3010,
        type: "network:res",
        requestId: "ok-1",
        status: 200,
      },
    ]);

    const details = db.listNetworkRequestDetails({ appName: "web" });
    assert.equal(details.length, 2);
    const errRow = details.find((d) => d.error !== null);
    const okRow = details.find((d) => d.status === 200);
    assert.equal(errRow?.error, "ETIMEDOUT");
    assert.ok(okRow);
  });

  it("deduplicates repeated console logs by fingerprint and increments count", () => {
    db.ingestBatch([
      {
        eventId: "l1",
        appName: "web",
        timestamp: 1000,
        type: "log",
        level: "error",
        message: "DB connection failed",
        data: { code: "ECONN" },
      },
      {
        eventId: "l2",
        appName: "web",
        timestamp: 2000,
        type: "log",
        level: "error",
        message: "DB connection failed",
        data: { code: "ECONN" },
      },
    ]);

    const logs = db.listLogs({ appName: "web" });
    assert.equal(logs.length, 1);
    assert.equal(logs[0]?.count, 2);
    assert.equal(logs[0]?.first_seen, 1000);
    assert.equal(logs[0]?.last_seen, 2000);
  });
});
