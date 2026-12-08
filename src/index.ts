import { EventBatcher } from "./core/batcher.js";
import { interceptGlobalConsole } from "./core/console-helper.js";
import { createFingerprint } from "./core/fingerprint.js";
import { createId } from "./core/id.js";
import {
  NetworkDeduplicator,
  type NetworkDedupeEntry,
} from "./core/network-dedupe.js";
import {
  attachAxiosInterceptors,
  interceptGlobalFetch,
  startNetworkRequest,
  wrapFetch,
} from "./core/network-helpers.js";
import { VHTransport } from "./core/transport.js";

import type {
  VHAxiosLike,
  VHEvent,
  VHFetchOptions,
  VHInterceptConsoleOptions,
  VHLogLevel,
  VHNetworkEndInput,
  VHNetworkRequestInput,
  VHNetworkResponseInput,
  VHNetworkStartInput,
  VHOptions,
  VHTransportLike,
} from "./core/types.js";

export type {
  VHAxiosConfigLike,
  VHAxiosErrorLike,
  VHAxiosLike,
  VHAxiosResponseLike,
  VHEvent,
  VHFetchOptions,
  VHHeaders,
  VHInterceptConsoleOptions,
  VHLogEvent,
  VHLogLevel,
  VHNetworkEndInput,
  VHNetworkRequestEvent,
  VHNetworkRequestInput,
  VHNetworkResponseEvent,
  VHNetworkResponseInput,
  VHNetworkStartInput,
  VHOptions,
  VHQueryParams,
  VHTransportLike,
} from "./core/types.js";

export type { NetworkDedupeEntry } from "./core/network-dedupe.js";

const DEFAULT_SERVER_URL = "http://localhost:4317";

export interface VHClient {
  log: Record<
    VHLogLevel,
    (message: string, data?: Record<string, unknown>) => void
  >;

  network: {
    req(input: VHNetworkRequestInput): void;
    res(input: VHNetworkResponseInput): void;
    start(input: VHNetworkStartInput): (res?: VHNetworkEndInput) => void;
    wrapFetch(fetchImpl?: typeof fetch, options?: VHFetchOptions): typeof fetch;
    interceptFetch(options?: VHFetchOptions): () => void;
    attachAxios(axiosInstance: VHAxiosLike, options?: VHFetchOptions): () => void;
    getStored(): NetworkDedupeEntry[];
  };

  interceptConsole(options?: VHInterceptConsoleOptions): () => void;
  flush(): Promise<void>;
  destroy(): Promise<void>;
}

function createNoopClient(): VHClient {
  const noop = () => {};

  return {
    log: {
      debug: noop,
      info: noop,
      warn: noop,
      error: noop,
    },
    network: {
      req: noop,
      res: noop,
      start: () => noop,
      wrapFetch: (fetchImpl = globalThis.fetch) => fetchImpl,
      interceptFetch: () => noop,
      attachAxios: () => noop,
      getStored: () => [],
    },
    interceptConsole: () => noop,
    flush: async () => {},
    destroy: async () => {},
  };
}

/**
 * Creates a VH Dev Helper client for sending application logs and network events.
 */
export function createVH(options: VHOptions): VHClient {
  const disabled =
    options.isDisabled === true ||
    (options.isDisabled === undefined && options.enabled === false);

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
      (Array.isArray(rawServerUrl) ? rawServerUrl : [rawServerUrl]).map((url) =>
        url.trim(),
      ),
    ),
  ];

  if (
    serverUrls.length === 0 ||
    serverUrls.some((url) => {
      try {
        const parsed = new URL(url);
        return !["http:", "https:"].includes(parsed.protocol);
      } catch {
        return true;
      }
    })
  ) {
    throw new Error("serverUrl must contain valid http:// or https:// URLs");
  }

  const showConsoleOnLog = options.showConsoleOnLog ?? true;
  const silent = options.silent ?? false;

  const transports: VHTransportLike[] = serverUrls.map((serverUrl) =>
    options.transportFactory
      ? options.transportFactory(serverUrl)
      : new VHTransport({ serverUrl, silent }),
  );

  const batcher = new EventBatcher({
    maxBatchSize: options.maxBatchSize ?? 50,
    flushIntervalMs: options.flushIntervalMs ?? 5000,
    maxQueueSize: options.maxQueueSize ?? 5000,

    async onFlush(events) {
      await Promise.all(
        transports.map((transport) => transport.sendBatch(events)),
      );
    },
  });

  const deduplicator = new NetworkDeduplicator({
    enabled: options.deduplicateNetwork ?? true,
    reuseRequestIdOnDedupe: options.reuseRequestIdOnDedupe ?? true,
    pendingRequestTimeoutMs: options.pendingRequestTimeoutMs ?? 30000,
    enqueue: (event) => {
      batcher.enqueue(event);
    },
    removeQueuedByRequestId: (requestId) => {
      batcher.removeWhere(
        (event) =>
          (event.type === "network:req" || event.type === "network:res") &&
          event.requestId === requestId,
      );
    },
  });

  let destroyed = false;
  let destroying = false;
  const pendingLogs = new Set<Promise<void>>();

  async function waitForPendingLogs(): Promise<void> {
    while (pendingLogs.size > 0) {
      await Promise.all([...pendingLogs]);
    }
  }

  function assertActive(): void {
    if (destroyed || destroying) {
      throw new Error("VH client has been destroyed");
    }
  }

  function enqueue(event: VHEvent): void {
    assertActive();
    batcher.enqueue(event);
  }

  function writeLog(
    level: VHLogLevel,
    message: string,
    data?: Record<string, unknown>,
  ): void {
    assertActive();

    if (showConsoleOnLog) {
      if (data === undefined) {
        console[level](`[${appName}] ${message}`);
      } else {
        console[level](`[${appName}] ${message}`, data);
      }
    }

    const pending = createFingerprint(level, message, data)
      .then((fingerprint) => {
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
          ...(data === undefined ? {} : { data }),
          timestamp: Date.now(),
        });
      })
      .catch((error: unknown) => {
        if (!silent) {
          console.error("[vh-dev-client] Failed to create log event", error);
        }
      })
      .then(() => {
        pendingLogs.delete(pending);
      });

    pendingLogs.add(pending);
  }

  const log: VHClient["log"] = {
    debug: (message, data) => writeLog("debug", message, data),
    info: (message, data) => writeLog("info", message, data),
    warn: (message, data) => writeLog("warn", message, data),
    error: (message, data) => writeLog("error", message, data),
  };

  const networkSink = {
    req(input: VHNetworkRequestInput): void {
      assertActive();
      deduplicator.onRequest({
        type: "network:req",
        eventId: createId(),
        appName,
        requestId: input.requestId,
        method: input.method,
        url: input.url,
        ...(input.params === undefined ? {} : { params: input.params }),
        ...(input.headers === undefined ? {} : { headers: input.headers }),
        ...(input.body === undefined ? {} : { body: input.body }),
        timestamp: Date.now(),
      });
    },

    res(input: VHNetworkResponseInput): void {
      assertActive();
      deduplicator.onResponse({
        type: "network:res",
        eventId: createId(),
        appName,
        requestId: input.requestId,
        ...(input.method === undefined ? {} : { method: input.method }),
        ...(input.url === undefined ? {} : { url: input.url }),
        ...(input.status === undefined ? {} : { status: input.status }),
        ...(input.statusText === undefined
          ? {}
          : { statusText: input.statusText }),
        ...(input.headers === undefined ? {} : { headers: input.headers }),
        ...(input.body === undefined ? {} : { body: input.body }),
        ...(input.durationMs === undefined
          ? {}
          : { durationMs: input.durationMs }),
        ...(input.error === undefined ? {} : { error: input.error }),
        timestamp: Date.now(),
      });
    },
  };

  // Keep enqueue referenced for direct event callers if needed in future.
  void enqueue;

  return {
    log,

    network: {
      req: networkSink.req,
      res: networkSink.res,
      start: (input) => startNetworkRequest(networkSink, input),
      wrapFetch: (fetchImpl, fetchOptions) =>
        wrapFetch(networkSink, fetchImpl, fetchOptions),
      interceptFetch: (fetchOptions) =>
        interceptGlobalFetch(networkSink, fetchOptions),
      attachAxios: (axiosInstance, axiosOptions) =>
        attachAxiosInterceptors(networkSink, axiosInstance, axiosOptions),
      getStored: () => deduplicator.getStoredEntries(),
    },

    interceptConsole: (consoleOptions) =>
      interceptGlobalConsole(log, consoleOptions),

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
    },
  };
}
