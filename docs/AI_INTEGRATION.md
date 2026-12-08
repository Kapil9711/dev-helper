# AI Integration Guide for `vh-dev-client`

This guide is written for AI coding assistants integrating `vh-dev-client` into a user's project.

## Goal

Set up **network logging** and **application/console logging** using `vh-dev-client` with minimal code changes, zero production overhead, and automatic status-based network deduplication.

---

## Step-by-Step Implementation Checklist

### 1. Create a Single Shared Client Module

Create one module (e.g. `src/lib/vh.ts` or `src/utils/vh.ts`) so the client is initialized once:

```ts
import { createVH } from "vh-dev-client";

const isProd = process.env.NODE_ENV === "production";

export const vh = createVH({
  appName: "REPLACE_WITH_PROJECT_NAME",
  serverUrl: process.env.NEXT_PUBLIC_VH_SERVER_URL || process.env.VH_SERVER_URL || "http://localhost:4317",
  isDisabled: isProd,
  showConsoleOnLog: true,
  deduplicateNetwork: true,
});
```

- When `isDisabled: true`, `createVH` returns a zero-cost no-op client (no timers, no sockets, no validation errors even if env vars are empty).
- For **React Native** without `process.env.NODE_ENV`, use `isDisabled: !__DEV__`.

### 2. Wire Network Logging

Inspect the project to see which HTTP client(s) it uses, then apply the matching pattern:

#### Case A: Project uses `axios`
Find where `axios.create(...)` is called (or the shared `api` instance) and attach the interceptor once:

```ts
import { vh } from "./vh";

// Right after creating the axios instance:
vh.network.attachAxios(api, {
  shouldCapture: (url) => !url.includes("localhost:4317"),
});
```

#### Case B: Project uses `fetch` (Next.js, React, React Native, Node 18+)
In the client/app entry point (e.g. `app/providers.tsx`, `src/main.tsx`, `App.tsx`, or server entry):

```ts
import { vh } from "./vh";

// Call once at startup:
vh.network.interceptFetch({
  shouldCapture: (url) =>
    !url.includes("localhost:4317") && !url.includes("/_next/"),
});
```

*(In React `useEffect`, return the cleanup function returned by `vh.network.interceptFetch()` so StrictMode double-mounts cleanly.)*

#### Case C: Project uses a custom HTTP wrapper
Use `vh.network.start(...)`:

```ts
const end = vh.network.start({ method, url, headers, body });
try {
  const response = await doRequest();
  end({ status: response.status, headers: response.headers, body: response.data });
  return response;
} catch (error) {
  end({ error: error instanceof Error ? error.message : String(error) });
  throw error;
}
```

### 3. Wire Application & Console Logging

Choose one or both depending on the project:

- **Automatic console capture** (easiest for existing projects):
  Call `vh.interceptConsole()` once at app startup (in React `useEffect`, return the cleanup function).
- **Explicit logger integration**:
  If the project already has a logger utility, forward `debug`, `info`, `warn`, `error` calls to `vh.log[level](message, data)`.
- **Error boundaries / global error handlers**:
  Call `vh.log.error(error.message, { stack: error.stack })`.

### 4. Short-Lived Scripts / Serverless / Tests

If the target code is a script that exits after running, add:

```ts
await vh.flush();
await vh.destroy();
```

### 5. Verify

1. Confirm TypeScript compiles (`tsc --noEmit` or project build).
2. Verify `isDisabled` is `true` in production builds.
3. Confirm no duplicate interceptors are registered on hot reload / React StrictMode (`interceptFetch`, `attachAxios`, and `interceptConsole` all return a cleanup/eject function).
