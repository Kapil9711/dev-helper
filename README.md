# vh-dev-client

Development logging and network monitoring SDK for **VH Dev Helper** (Browser, Node.js, and React Native).

> **AI Assistant Note:** If you were asked to integrate `vh-dev-client` into a project for network logging and application/console logging, read [docs/AI_INTEGRATION.md](./docs/AI_INTEGRATION.md) for a step-by-step implementation recipe.

---

## Installation

```bash
npm install vh-dev-client
# or
yarn add vh-dev-client
```

## Quick Start (3 Lines)

```ts
import { createVH } from "vh-dev-client";

export const vh = createVH({
  appName: "my-app",
  serverUrl: "http://localhost:4317", // optional, defaults to http://localhost:4317
  isDisabled: process.env.NODE_ENV === "production",
});

// 1. Auto-capture all fetch() calls
vh.network.interceptFetch();

// 2. Auto-capture console.log / info / warn / error (optional)
vh.interceptConsole();
```

---

## Network Logging

### Option A: Auto-capture `fetch` (Browser / Next.js / React Native / Node 18+)

Patch global `fetch`:

```ts
const restoreFetch = vh.network.interceptFetch({
  // Optional: skip noisy URLs (e.g. Next.js HMR or analytics)
  shouldCapture: (url) => !url.includes("/_next/"),
});
```

Or wrap a specific `fetch` function without mutating `globalThis.fetch`:

```ts
const apiFetch = vh.network.wrapFetch(fetch);
const res = await apiFetch("/api/products");
```

### Option B: Auto-capture `axios`

Attach once to your Axios instance (no extra dependencies required):

```ts
import axios from "axios";
import { vh } from "./vh";

export const api = axios.create({ baseURL: "https://api.example.com" });

const ejectVH = vh.network.attachAxios(api);
```

This automatically captures:
- Request method, full URL, query params, headers, and body
- Response status, statusText, headers, body, and `durationMs`
- Error responses (4xx/5xx) and network errors

### Option C: Simple Manual Helper (`vh.network.start`)

If you use a custom HTTP client, `vh.network.start()` handles `requestId` and `durationMs` for you:

```ts
const end = vh.network.start({
  method: "POST",
  url: "/api/orders",
  body: { itemId: 123 },
});

try {
  const res = await customRequest();
  end({ status: res.status, body: res.data });
} catch (err) {
  end({ error: err instanceof Error ? err.message : String(err) });
  throw err;
}
```

Low-level `vh.network.req({ requestId, ... })` and `vh.network.res({ requestId, ... })` are also available if you manage `requestId` yourself.

---

## Status-Based Network Deduplication

By default (`deduplicateNetwork: true`), `vh-dev-client` avoids flooding logs when the same endpoint is called repeatedly:

- **Same request + same status** (e.g. `GET /api/products` returns `200`, then later returns `200` again): the new request/response **replaces** the previous `200` entry instead of storing duplicates.
- **Same request + different status** (e.g. `GET /api/products` returns `200`, and another call returns `400`): **both** the `200` and `400` entries are kept separately.
- **Different query params** (e.g. `?page=1` vs `?page=2`): treated as distinct requests.
- `reuseRequestIdOnDedupe` (default `true`): reuses the original `requestId` for a `(method, url, status)` key across flushes so the VH server also replaces the previous entry when upserting by `requestId`.

You can disable this behavior with `deduplicateNetwork: false`.

---

## Application & Console Logging

### Direct Structured Logs

```ts
vh.log.debug("Cache miss", { key: "products:list" });
vh.log.info("User logged in", { userId: "u_123" });
vh.log.warn("Rate limit approaching", { remaining: 5 });
vh.log.error("Checkout failed", { orderId: "ord_9", error: err.message });
```

### Auto-Capture `console.*`

```ts
const restoreConsole = vh.interceptConsole({
  levels: ["log", "info", "warn", "error"], // default
});
```

`interceptConsole` includes a re-entrancy guard so `showConsoleOnLog: true` never causes an infinite loop.

---

## Entrypoints

- `vh-dev-client` — Universal entrypoint (also maps to React Native build when `react-native` condition is active)
- `vh-dev-client/browser` — Browser entrypoint
- `vh-dev-client/node` — Node.js entrypoint

---

## Configuration (`VHOptions`)

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `appName` | `string` | **required** | Application identifier shown in VH Dev Helper |
| `serverUrl` | `string \| string[]` | `"http://localhost:4317"` | VH Dev Helper server URL(s) |
| `isDisabled` | `boolean` | `false` | Disables all capture, timers, and socket connections (safe in production) |
| `enabled` | `boolean` | `true` | Alias for `!isDisabled` |
| `showConsoleOnLog` | `boolean` | `true` | Mirrors `vh.log.*` calls to `console` |
| `silent` | `boolean` | `false` | Suppresses internal `[VH Client]` connection logs |
| `deduplicateNetwork` | `boolean` | `true` | Deduplicates network logs by `(method, url, status)` |
| `reuseRequestIdOnDedupe` | `boolean` | `true` | Reuses `requestId` for matching `(method, url, status)` across flushes |
| `maxBatchSize` | `number` | `50` | Max events per batch |
| `flushIntervalMs` | `number` | `5000` | Auto-flush interval in ms |
| `maxQueueSize` | `number` | `5000` | Max queued events in memory |

---

## Short-Lived Node.js Scripts

In scripts or CLI tools that exit immediately, flush and destroy the client before exiting:

```ts
try {
  // ... your code
} finally {
  await vh.flush();
  await vh.destroy();
}
```
