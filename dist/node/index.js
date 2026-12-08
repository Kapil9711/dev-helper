// src/core/batcher.ts
var EventBatcher = class {
  queue = [];
  maxBatchSize;
  flushIntervalMs;
  maxQueueSize;
  onFlush;
  timer;
  activeFlush = null;
  flushRequested = false;
  destroyed = false;
  constructor(options) {
    this.maxBatchSize = options.maxBatchSize ?? 50;
    this.flushIntervalMs = options.flushIntervalMs ?? 5e3;
    this.maxQueueSize = options.maxQueueSize ?? 5e3;
    this.onFlush = options.onFlush;
    this.timer = setInterval(() => {
      void this.flush();
    }, this.flushIntervalMs);
    if (this.timer && typeof this.timer.unref === "function") {
      this.timer.unref();
    }
  }
  enqueue(event) {
    if (this.destroyed) {
      return false;
    }
    if (this.queue.length >= this.maxQueueSize) {
      this.queue.shift();
    }
    this.queue.push(event);
    if (this.queue.length >= this.maxBatchSize) {
      void this.flush();
    }
    return true;
  }
  /**
   * Removes queued events matching the predicate and returns the count removed.
   */
  removeWhere(predicate) {
    if (this.queue.length === 0) {
      return 0;
    }
    const nextQueue = [];
    let removed = 0;
    for (const event of this.queue) {
      if (predicate(event)) {
        removed++;
      } else {
        nextQueue.push(event);
      }
    }
    if (removed > 0) {
      this.queue = nextQueue;
    }
    return removed;
  }
  /**
   * Flushes queued events. If a flush is already running, waits for it
   * and ensures any remaining events are processed before resolving.
   */
  async flush() {
    if (this.destroyed && this.queue.length === 0) {
      return;
    }
    if (this.activeFlush) {
      this.flushRequested = true;
      await this.activeFlush;
      return;
    }
    this.activeFlush = this.runFlushLoop();
    try {
      await this.activeFlush;
    } finally {
      this.activeFlush = null;
    }
  }
  async runFlushLoop() {
    do {
      this.flushRequested = false;
      if (this.queue.length === 0) {
        break;
      }
      const batch = this.queue.splice(0, this.maxBatchSize);
      try {
        await this.onFlush(batch);
      } catch {
        this.queue.unshift(...batch);
        if (this.queue.length > this.maxQueueSize) {
          this.queue.splice(0, this.queue.length - this.maxQueueSize);
        }
        break;
      }
    } while (this.flushRequested || this.queue.length >= this.maxBatchSize || this.destroyed && this.queue.length > 0);
  }
  async destroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = void 0;
    }
    this.destroyed = true;
    await this.flush();
  }
  get size() {
    return this.queue.length;
  }
};

// src/core/console-helper.ts
function formatConsoleArgs(args) {
  if (args.length === 0) {
    return { message: "" };
  }
  const [first, ...rest] = args;
  if (typeof first === "string") {
    if (rest.length === 0) {
      return { message: first };
    }
    if (rest.length === 1 && rest[0] !== null && typeof rest[0] === "object" && !Array.isArray(rest[0]) && !(rest[0] instanceof Error)) {
      return { message: first, data: rest[0] };
    }
    return { message: first, data: { args: rest } };
  }
  if (first instanceof Error) {
    return {
      message: first.message || first.name,
      data: {
        name: first.name,
        stack: first.stack,
        ...rest.length > 0 ? { args: rest } : {}
      }
    };
  }
  let message;
  if (typeof first === "object") {
    try {
      message = JSON.stringify(first);
    } catch {
      message = String(first);
    }
  } else {
    message = String(first);
  }
  return {
    message,
    ...rest.length > 0 ? { data: { args: rest } } : {}
  };
}
function interceptGlobalConsole(log, options = {}) {
  const levels = options.levels ?? [
    "debug",
    "info",
    "warn",
    "error",
    "log"
  ];
  const originals = /* @__PURE__ */ new Map();
  let inInterceptor = false;
  for (const methodName of levels) {
    const original = console[methodName];
    originals.set(methodName, original);
    const targetLevel = methodName === "log" ? "info" : methodName;
    console[methodName] = (...args) => {
      if (inInterceptor) {
        original.apply(console, args);
        return;
      }
      if (typeof args[0] === "string" && args[0].startsWith("[VH Client]")) {
        original.apply(console, args);
        return;
      }
      inInterceptor = true;
      try {
        const { message, data } = formatConsoleArgs(args);
        log[targetLevel](message, data);
      } finally {
        inInterceptor = false;
      }
    };
  }
  return () => {
    for (const [methodName, original] of originals.entries()) {
      console[methodName] = original;
    }
    originals.clear();
  };
}

// src/core/fingerprint.ts
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
function stableStringify(value, seen = /* @__PURE__ */ new WeakSet()) {
  if (value === null || value === void 0) {
    return value === null ? "null" : "undefined";
  }
  if (typeof value === "bigint") {
    return JSON.stringify(value.toString());
  }
  if (typeof value !== "object") {
    return JSON.stringify(value) ?? "undefined";
  }
  if (seen.has(value)) {
    return '"[Circular]"';
  }
  seen.add(value);
  try {
    if (value instanceof Date) {
      return JSON.stringify(
        Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString()
      );
    }
    if (value instanceof RegExp) {
      return JSON.stringify(value.toString());
    }
    if (value instanceof Error) {
      const errorRecord = {
        name: value.name,
        message: value.message,
        ...value.stack ? { stack: value.stack } : {}
      };
      for (const key of Object.keys(value)) {
        errorRecord[key] = value[key];
      }
      return stableStringify(errorRecord, seen);
    }
    if (Array.isArray(value)) {
      return `[${value.map((item) => stableStringify(item, seen)).join(",")}]`;
    }
    if (value instanceof Set) {
      return stableStringify([...value], seen);
    }
    if (value instanceof Map) {
      const entries = [...value.entries()].sort(
        ([a], [b]) => String(a).localeCompare(String(b))
      );
      return stableStringify(Object.fromEntries(entries), seen);
    }
    const record = value;
    const keys = Object.keys(record).sort();
    return `{${keys.map(
      (key) => `${JSON.stringify(key)}:${stableStringify(record[key], seen)}`
    ).join(",")}}`;
  } finally {
    seen.delete(value);
  }
}
async function createFingerprint(level, message, data) {
  const input = stableStringify({
    level,
    message,
    data: data ?? null
  });
  return bytesToHex(sha256(utf8ToBytes(input)));
}

// src/core/id.ts
function createId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return [
    Date.now().toString(36),
    Math.random().toString(36).slice(2),
    Math.random().toString(36).slice(2)
  ].join("-");
}

// src/core/network-dedupe.ts
function buildUrlKey(url, params) {
  if (!params || Object.keys(params).length === 0) {
    return url;
  }
  return `${url}?${stableStringify(params)}`;
}
function buildNetworkDedupeKey(method, url, status, error, params) {
  const normalizedMethod = (method || "UNKNOWN").toUpperCase();
  const urlKey = buildUrlKey(url, params);
  const statusKey = status !== void 0 ? String(status) : error ? "ERROR" : "UNKNOWN";
  return `${normalizedMethod} ${urlKey}::${statusKey}`;
}
var NetworkDeduplicator = class {
  enabled;
  reuseRequestIdOnDedupe;
  pendingRequestTimeoutMs;
  enqueue;
  removeQueuedByRequestId;
  pending = /* @__PURE__ */ new Map();
  storedByKey = /* @__PURE__ */ new Map();
  constructor(options) {
    this.enabled = options.enabled ?? true;
    this.reuseRequestIdOnDedupe = options.reuseRequestIdOnDedupe ?? true;
    this.pendingRequestTimeoutMs = options.pendingRequestTimeoutMs ?? 3e4;
    this.enqueue = options.enqueue;
    this.removeQueuedByRequestId = options.removeQueuedByRequestId;
  }
  onRequest(event) {
    if (!this.enabled) {
      this.enqueue(event);
      return;
    }
    const existing = this.pending.get(event.requestId);
    if (existing?.timer) {
      clearTimeout(existing.timer);
    }
    let timer;
    if (this.pendingRequestTimeoutMs > 0) {
      timer = setTimeout(() => {
        const orphaned = this.pending.get(event.requestId);
        if (orphaned) {
          this.pending.delete(event.requestId);
          this.enqueue(orphaned.event);
        }
      }, this.pendingRequestTimeoutMs);
      if (typeof timer.unref === "function") {
        timer.unref();
      }
    }
    this.pending.set(event.requestId, { event, timer });
  }
  onResponse(event) {
    if (!this.enabled) {
      this.enqueue(event);
      return;
    }
    const pendingEntry = this.pending.get(event.requestId);
    if (pendingEntry) {
      if (pendingEntry.timer) {
        clearTimeout(pendingEntry.timer);
      }
      this.pending.delete(event.requestId);
    }
    const reqEvent = pendingEntry?.event;
    const method = event.method ?? reqEvent?.method ?? "UNKNOWN";
    const url = event.url ?? reqEvent?.url ?? "";
    const dedupeKey = buildNetworkDedupeKey(
      method,
      url,
      event.status,
      event.error,
      reqEvent?.params
    );
    const previous = this.storedByKey.get(dedupeKey);
    let effectiveRequestId = event.requestId;
    if (previous) {
      this.removeQueuedByRequestId(previous.requestId);
      if (this.reuseRequestIdOnDedupe) {
        effectiveRequestId = previous.requestId;
      }
    }
    const normalizedReq = reqEvent ? { ...reqEvent, requestId: effectiveRequestId } : void 0;
    const normalizedRes = {
      ...event,
      requestId: effectiveRequestId,
      ...event.method === void 0 && reqEvent?.method !== void 0 ? { method: reqEvent.method } : {},
      ...event.url === void 0 && reqEvent?.url !== void 0 ? { url: reqEvent.url } : {}
    };
    this.storedByKey.set(dedupeKey, {
      dedupeKey,
      requestId: effectiveRequestId,
      ...normalizedReq ? { req: normalizedReq } : {},
      res: normalizedRes
    });
    if (normalizedReq) {
      this.enqueue(normalizedReq);
    }
    this.enqueue(normalizedRes);
  }
  /**
   * Flushes any pending requests that have not received a response yet.
   * Should be called during client destruction so in-flight requests are not lost.
   */
  flushPendingOrphans() {
    for (const [requestId, pendingEntry] of this.pending.entries()) {
      if (pendingEntry.timer) {
        clearTimeout(pendingEntry.timer);
      }
      this.pending.delete(requestId);
      this.enqueue(pendingEntry.event);
    }
  }
  /**
   * Returns a snapshot of the latest stored network entries keyed by (method, url, status).
   */
  getStoredEntries() {
    return [...this.storedByKey.values()];
  }
  clear() {
    for (const pendingEntry of this.pending.values()) {
      if (pendingEntry.timer) {
        clearTimeout(pendingEntry.timer);
      }
    }
    this.pending.clear();
    this.storedByKey.clear();
  }
};

// src/core/network-helpers.ts
function toHeadersRecord(headers) {
  if (!headers || typeof headers !== "object") {
    return void 0;
  }
  const record = {};
  if (typeof headers.forEach === "function") {
    headers.forEach((value, key) => {
      record[key] = String(value);
    });
    return Object.keys(record).length > 0 ? record : void 0;
  }
  for (const [key, value] of Object.entries(
    headers
  )) {
    if (value !== void 0 && value !== null && typeof value !== "object") {
      record[key] = String(value);
    }
  }
  return Object.keys(record).length > 0 ? record : void 0;
}
function truncateText(text, maxLength) {
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, maxLength)}...[truncated]`;
}
async function readFetchResponseBody(response, maxBodyLength) {
  try {
    const cloned = response.clone();
    const contentType = cloned.headers.get("content-type") ?? "";
    const text = await cloned.text();
    if (!text) {
      return void 0;
    }
    if (contentType.includes("application/json")) {
      try {
        return JSON.parse(text);
      } catch {
        return truncateText(text, maxBodyLength);
      }
    }
    return truncateText(text, maxBodyLength);
  } catch {
    return void 0;
  }
}
function resolveAxiosUrl(config) {
  const url = config.url ?? "";
  const baseURL = config.baseURL ?? "";
  if (!baseURL || /^https?:\/\//i.test(url)) {
    return url;
  }
  const cleanBase = baseURL.replace(/\/+$/, "");
  const cleanUrl = url.replace(/^\/+/, "");
  return cleanUrl ? `${cleanBase}/${cleanUrl}` : cleanBase;
}
function startNetworkRequest(sink, input) {
  const requestId = input.requestId ?? createId();
  const startedAt = Date.now();
  let finished = false;
  sink.req({
    requestId,
    method: input.method,
    url: input.url,
    ...input.params !== void 0 ? { params: input.params } : {},
    ...input.headers !== void 0 ? { headers: input.headers } : {},
    ...input.body !== void 0 ? { body: input.body } : {}
  });
  return (res = {}) => {
    if (finished) {
      return;
    }
    finished = true;
    sink.res({
      requestId,
      method: input.method,
      url: input.url,
      durationMs: res.durationMs ?? Date.now() - startedAt,
      ...res.status !== void 0 ? { status: res.status } : {},
      ...res.statusText !== void 0 ? { statusText: res.statusText } : {},
      ...res.headers !== void 0 ? { headers: res.headers } : {},
      ...res.body !== void 0 ? { body: res.body } : {},
      ...res.error !== void 0 ? { error: res.error } : {}
    });
  };
}
function wrapFetch(sink, fetchImpl = globalThis.fetch, options = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("A valid fetch implementation is required");
  }
  const captureHeaders = options.captureHeaders ?? true;
  const captureBody = options.captureBody ?? true;
  const maxBodyLength = options.maxBodyLength ?? 16384;
  return async function vhWrappedFetch(input, init) {
    const isRequestObj = typeof Request !== "undefined" && input instanceof Request;
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : isRequestObj ? input.url : String(input);
    const method = (init?.method ?? (isRequestObj ? input.method : void 0) ?? "GET").toUpperCase();
    if (options.shouldCapture && !options.shouldCapture(url, method)) {
      return fetchImpl(input, init);
    }
    const reqHeaders = captureHeaders ? toHeadersRecord(
      init?.headers ?? (isRequestObj ? input.headers : void 0)
    ) : void 0;
    let reqBody;
    if (captureBody && init?.body !== void 0) {
      if (typeof init.body === "string") {
        try {
          reqBody = JSON.parse(init.body);
        } catch {
          reqBody = truncateText(init.body, maxBodyLength);
        }
      } else if (typeof init.body === "object") {
        reqBody = "[Stream/Binary Body]";
      } else {
        reqBody = init.body;
      }
    }
    const finish = startNetworkRequest(sink, {
      method,
      url,
      ...reqHeaders ? { headers: reqHeaders } : {},
      ...reqBody !== void 0 ? { body: reqBody } : {}
    });
    try {
      const response = await fetchImpl(input, init);
      const resHeaders = captureHeaders ? toHeadersRecord(response.headers) : void 0;
      const resBody = captureBody ? await readFetchResponseBody(response, maxBodyLength) : void 0;
      finish({
        status: response.status,
        statusText: response.statusText,
        ...resHeaders ? { headers: resHeaders } : {},
        ...resBody !== void 0 ? { body: resBody } : {}
      });
      return response;
    } catch (error) {
      finish({
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  };
}
function interceptGlobalFetch(sink, options = {}) {
  const originalFetch = globalThis.fetch;
  if (typeof originalFetch !== "function") {
    return () => {
    };
  }
  const wrapped = wrapFetch(sink, originalFetch.bind(globalThis), options);
  globalThis.fetch = wrapped;
  return () => {
    if (globalThis.fetch === wrapped) {
      globalThis.fetch = originalFetch;
    }
  };
}
function attachAxiosInterceptors(sink, axiosInstance, options = {}) {
  const captureHeaders = options.captureHeaders ?? true;
  const reqInterceptorId = axiosInstance.interceptors.request.use(
    (config) => {
      const method = (config.method ?? "GET").toUpperCase();
      const url = resolveAxiosUrl(config);
      if (options.shouldCapture && !options.shouldCapture(url, method)) {
        return config;
      }
      const requestId = createId();
      const startedAt = Date.now();
      config.metadata = {
        ...config.metadata,
        __vhRequestId: requestId,
        __vhStartedAt: startedAt,
        __vhMethod: method,
        __vhUrl: url
      };
      const headers = captureHeaders ? toHeadersRecord(config.headers) : void 0;
      sink.req({
        requestId,
        method,
        url,
        ...config.params && typeof config.params === "object" ? { params: config.params } : {},
        ...headers ? { headers } : {},
        ...options.captureBody !== false && config.data !== void 0 ? { body: config.data } : {}
      });
      return config;
    }
  );
  const resInterceptorId = axiosInstance.interceptors.response.use(
    (response) => {
      const meta = response.config?.metadata;
      const requestId = typeof meta?.__vhRequestId === "string" ? meta.__vhRequestId : void 0;
      if (requestId) {
        const startedAt = typeof meta?.__vhStartedAt === "number" ? meta.__vhStartedAt : Date.now();
        const method = typeof meta?.__vhMethod === "string" ? meta.__vhMethod : response.config?.method?.toUpperCase();
        const url = typeof meta?.__vhUrl === "string" ? meta.__vhUrl : response.config ? resolveAxiosUrl(response.config) : void 0;
        const headers = captureHeaders ? toHeadersRecord(response.headers) : void 0;
        sink.res({
          requestId,
          ...method ? { method } : {},
          ...url ? { url } : {},
          ...response.status !== void 0 ? { status: response.status } : {},
          ...response.statusText !== void 0 ? { statusText: response.statusText } : {},
          ...headers ? { headers } : {},
          ...options.captureBody !== false && response.data !== void 0 ? { body: response.data } : {},
          durationMs: Date.now() - startedAt
        });
      }
      return response;
    },
    (error) => {
      const axiosError = error;
      const config = axiosError?.config ?? axiosError?.response?.config;
      const meta = config?.metadata;
      const requestId = typeof meta?.__vhRequestId === "string" ? meta.__vhRequestId : void 0;
      if (requestId) {
        const startedAt = typeof meta?.__vhStartedAt === "number" ? meta.__vhStartedAt : Date.now();
        const method = typeof meta?.__vhMethod === "string" ? meta.__vhMethod : config?.method?.toUpperCase();
        const url = typeof meta?.__vhUrl === "string" ? meta.__vhUrl : config ? resolveAxiosUrl(config) : void 0;
        const resp = axiosError?.response;
        const headers = captureHeaders && resp ? toHeadersRecord(resp.headers) : void 0;
        sink.res({
          requestId,
          ...method ? { method } : {},
          ...url ? { url } : {},
          ...resp?.status !== void 0 ? { status: resp.status } : {},
          ...resp?.statusText !== void 0 ? { statusText: resp.statusText } : {},
          ...headers ? { headers } : {},
          ...options.captureBody !== false && resp?.data !== void 0 ? { body: resp.data } : {},
          durationMs: Date.now() - startedAt,
          error: axiosError?.message ?? (error instanceof Error ? error.message : String(error))
        });
      }
      return Promise.reject(error);
    }
  );
  return () => {
    axiosInstance.interceptors.request.eject(reqInterceptorId);
    axiosInstance.interceptors.response.eject(resInterceptorId);
  };
}

// src/core/transport.ts
import { io } from "socket.io-client";
var VHTransport = class {
  socket;
  timeoutMs;
  silent;
  constructor(options) {
    this.timeoutMs = options.timeoutMs ?? 5e3;
    this.silent = options.silent ?? false;
    this.socket = io(options.serverUrl, {
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5e3,
      timeout: this.timeoutMs
    });
    this.socket.on("connect", () => {
      if (!this.silent) {
        console.log("[VH Client] Connected:", this.socket.id);
      }
    });
    this.socket.on("connect_error", (error) => {
      if (!this.silent) {
        console.error("[VH Client] Connection error:", error.message);
      }
    });
    this.socket.on("disconnect", (reason) => {
      if (!this.silent) {
        console.log("[VH Client] Disconnected:", reason);
      }
    });
  }
  waitForConnection() {
    if (this.socket.connected) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timeout);
        this.socket.off("connect", onConnect);
        this.socket.off("connect_error", onConnectError);
      };
      const onConnect = () => {
        cleanup();
        resolve();
      };
      const onConnectError = (error) => {
        cleanup();
        reject(new Error(`Unable to connect to VH server: ${error.message}`));
      };
      const timeout = setTimeout(() => {
        cleanup();
        reject(
          new Error(`VH server connection timed out after ${this.timeoutMs}ms`)
        );
      }, this.timeoutMs);
      this.socket.once("connect", onConnect);
      this.socket.once("connect_error", onConnectError);
      if (this.socket.connected) {
        onConnect();
      }
    });
  }
  async sendBatch(events) {
    if (events.length === 0) {
      return;
    }
    await this.waitForConnection();
    await new Promise((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => {
        finish(
          new Error(
            `VH server acknowledgement timed out after ${this.timeoutMs}ms`
          )
        );
      }, this.timeoutMs);
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      };
      this.socket.emit("vh:events", events, (ack) => {
        if (!ack?.ok) {
          finish(new Error(ack?.error ?? "VH server rejected the batch"));
          return;
        }
        if (!this.silent) {
          console.log(`[VH Client] Server acknowledged ${events.length} events`);
        }
        finish();
      });
    });
  }
  async destroy() {
    this.socket.removeAllListeners();
    this.socket.disconnect();
  }
  get connected() {
    return this.socket.connected;
  }
};

// src/index.ts
var DEFAULT_SERVER_URL = "http://localhost:4317";
function createNoopClient() {
  const noop = () => {
  };
  return {
    log: {
      debug: noop,
      info: noop,
      warn: noop,
      error: noop
    },
    network: {
      req: noop,
      res: noop,
      start: () => noop,
      wrapFetch: (fetchImpl = globalThis.fetch) => fetchImpl,
      interceptFetch: () => noop,
      attachAxios: () => noop,
      getStored: () => []
    },
    interceptConsole: () => noop,
    flush: async () => {
    },
    destroy: async () => {
    }
  };
}
function createVH(options) {
  const disabled = options.isDisabled === true || options.isDisabled === void 0 && options.enabled === false;
  if (disabled) {
    return createNoopClient();
  }
  const appName = (options.appName ?? "").trim();
  if (!appName) {
    throw new Error("appName is required");
  }
  const rawServerUrl = options.serverUrl ?? DEFAULT_SERVER_URL;
  const serverUrls = [
    ...new Set(
      (Array.isArray(rawServerUrl) ? rawServerUrl : [rawServerUrl]).map(
        (url) => url.trim()
      )
    )
  ];
  if (serverUrls.length === 0 || serverUrls.some((url) => {
    try {
      const parsed = new URL(url);
      return !["http:", "https:"].includes(parsed.protocol);
    } catch {
      return true;
    }
  })) {
    throw new Error("serverUrl must contain valid http:// or https:// URLs");
  }
  const showConsoleOnLog = options.showConsoleOnLog ?? true;
  const silent = options.silent ?? false;
  const transports = serverUrls.map(
    (serverUrl) => options.transportFactory ? options.transportFactory(serverUrl) : new VHTransport({ serverUrl, silent })
  );
  const batcher = new EventBatcher({
    maxBatchSize: options.maxBatchSize ?? 50,
    flushIntervalMs: options.flushIntervalMs ?? 5e3,
    maxQueueSize: options.maxQueueSize ?? 5e3,
    async onFlush(events) {
      await Promise.all(
        transports.map((transport) => transport.sendBatch(events))
      );
    }
  });
  const deduplicator = new NetworkDeduplicator({
    enabled: options.deduplicateNetwork ?? true,
    reuseRequestIdOnDedupe: options.reuseRequestIdOnDedupe ?? true,
    pendingRequestTimeoutMs: options.pendingRequestTimeoutMs ?? 3e4,
    enqueue: (event) => {
      batcher.enqueue(event);
    },
    removeQueuedByRequestId: (requestId) => {
      batcher.removeWhere(
        (event) => (event.type === "network:req" || event.type === "network:res") && event.requestId === requestId
      );
    }
  });
  let destroyed = false;
  let destroying = false;
  const pendingLogs = /* @__PURE__ */ new Set();
  async function waitForPendingLogs() {
    while (pendingLogs.size > 0) {
      await Promise.all([...pendingLogs]);
    }
  }
  function assertActive() {
    if (destroyed || destroying) {
      throw new Error("VH client has been destroyed");
    }
  }
  function enqueue(event) {
    assertActive();
    batcher.enqueue(event);
  }
  function writeLog(level, message, data) {
    assertActive();
    if (showConsoleOnLog) {
      if (data === void 0) {
        console[level](`[${appName}] ${message}`);
      } else {
        console[level](`[${appName}] ${message}`, data);
      }
    }
    const pending = createFingerprint(level, message, data).then((fingerprint) => {
      if (destroyed || destroying) {
        return;
      }
      batcher.enqueue({
        type: "log",
        eventId: createId(),
        fingerprint,
        appName,
        level,
        message,
        ...data === void 0 ? {} : { data },
        timestamp: Date.now()
      });
    }).catch((error) => {
      if (!silent) {
        console.error("[vh-dev-client] Failed to create log event", error);
      }
    }).then(() => {
      pendingLogs.delete(pending);
    });
    pendingLogs.add(pending);
  }
  const log = {
    debug: (message, data) => writeLog("debug", message, data),
    info: (message, data) => writeLog("info", message, data),
    warn: (message, data) => writeLog("warn", message, data),
    error: (message, data) => writeLog("error", message, data)
  };
  const networkSink = {
    req(input) {
      assertActive();
      deduplicator.onRequest({
        type: "network:req",
        eventId: createId(),
        appName,
        requestId: input.requestId,
        method: input.method,
        url: input.url,
        ...input.params === void 0 ? {} : { params: input.params },
        ...input.headers === void 0 ? {} : { headers: input.headers },
        ...input.body === void 0 ? {} : { body: input.body },
        timestamp: Date.now()
      });
    },
    res(input) {
      assertActive();
      deduplicator.onResponse({
        type: "network:res",
        eventId: createId(),
        appName,
        requestId: input.requestId,
        ...input.method === void 0 ? {} : { method: input.method },
        ...input.url === void 0 ? {} : { url: input.url },
        ...input.status === void 0 ? {} : { status: input.status },
        ...input.statusText === void 0 ? {} : { statusText: input.statusText },
        ...input.headers === void 0 ? {} : { headers: input.headers },
        ...input.body === void 0 ? {} : { body: input.body },
        ...input.durationMs === void 0 ? {} : { durationMs: input.durationMs },
        ...input.error === void 0 ? {} : { error: input.error },
        timestamp: Date.now()
      });
    }
  };
  void enqueue;
  return {
    log,
    network: {
      req: networkSink.req,
      res: networkSink.res,
      start: (input) => startNetworkRequest(networkSink, input),
      wrapFetch: (fetchImpl, fetchOptions) => wrapFetch(networkSink, fetchImpl, fetchOptions),
      interceptFetch: (fetchOptions) => interceptGlobalFetch(networkSink, fetchOptions),
      attachAxios: (axiosInstance, axiosOptions) => attachAxiosInterceptors(networkSink, axiosInstance, axiosOptions),
      getStored: () => deduplicator.getStoredEntries()
    },
    interceptConsole: (consoleOptions) => interceptGlobalConsole(log, consoleOptions),
    async flush() {
      await waitForPendingLogs();
      await batcher.flush();
    },
    async destroy() {
      if (destroyed || destroying) {
        return;
      }
      destroying = true;
      await waitForPendingLogs();
      deduplicator.flushPendingOrphans();
      await batcher.destroy();
      deduplicator.clear();
      destroyed = true;
      await Promise.all(transports.map((transport) => transport.destroy()));
    }
  };
}
export {
  createVH
};
//# sourceMappingURL=index.js.map