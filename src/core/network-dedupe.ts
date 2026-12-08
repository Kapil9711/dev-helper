import { stableStringify } from "./fingerprint.js";
import type {
  VHNetworkRequestEvent,
  VHNetworkResponseEvent,
  VHQueryParams,
} from "./types.js";

export interface NetworkDedupeEntry {
  dedupeKey: string;
  requestId: string;
  req?: VHNetworkRequestEvent;
  res: VHNetworkResponseEvent;
}

export interface NetworkDeduplicatorOptions {
  enabled?: boolean;
  reuseRequestIdOnDedupe?: boolean;
  pendingRequestTimeoutMs?: number;
  enqueue: (event: VHNetworkRequestEvent | VHNetworkResponseEvent) => void;
  removeQueuedByRequestId: (requestId: string) => void;
}

interface PendingRequest {
  event: VHNetworkRequestEvent;
  timer?: ReturnType<typeof setTimeout>;
}

function buildUrlKey(url: string, params?: VHQueryParams): string {
  if (!params || Object.keys(params).length === 0) {
    return url;
  }
  return `${url}?${stableStringify(params)}`;
}

/**
 * Builds the deduplication key for a network request + status pair.
 * Same method + URL + status maps to the same key; different statuses map to different keys.
 */
export function buildNetworkDedupeKey(
  method: string,
  url: string,
  status?: number,
  error?: string,
  params?: VHQueryParams,
): string {
  const normalizedMethod = (method || "UNKNOWN").toUpperCase();
  const urlKey = buildUrlKey(url, params);
  const statusKey =
    status !== undefined ? String(status) : error ? "ERROR" : "UNKNOWN";

  return `${normalizedMethod} ${urlKey}::${statusKey}`;
}

/**
 * Deduplicates repeated network requests by (method, url, status):
 * - Same request + same status: replaces the previous request/response pair.
 * - Same request + different status (e.g. 200 vs 400): keeps both.
 */
export class NetworkDeduplicator {
  private readonly enabled: boolean;
  private readonly reuseRequestIdOnDedupe: boolean;
  private readonly pendingRequestTimeoutMs: number;
  private readonly enqueue: NetworkDeduplicatorOptions["enqueue"];
  private readonly removeQueuedByRequestId: NetworkDeduplicatorOptions["removeQueuedByRequestId"];

  private readonly pending = new Map<string, PendingRequest>();
  private readonly storedByKey = new Map<string, NetworkDedupeEntry>();

  constructor(options: NetworkDeduplicatorOptions) {
    this.enabled = options.enabled ?? true;
    this.reuseRequestIdOnDedupe = options.reuseRequestIdOnDedupe ?? true;
    this.pendingRequestTimeoutMs = options.pendingRequestTimeoutMs ?? 30000;
    this.enqueue = options.enqueue;
    this.removeQueuedByRequestId = options.removeQueuedByRequestId;
  }

  onRequest(event: VHNetworkRequestEvent): void {
    if (!this.enabled) {
      this.enqueue(event);
      return;
    }

    const existing = this.pending.get(event.requestId);
    if (existing?.timer) {
      clearTimeout(existing.timer);
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    if (this.pendingRequestTimeoutMs > 0) {
      timer = setTimeout(() => {
        const orphaned = this.pending.get(event.requestId);
        if (orphaned) {
          this.pending.delete(event.requestId);
          this.enqueue(orphaned.event);
        }
      }, this.pendingRequestTimeoutMs);

      if (typeof (timer as { unref?: () => void }).unref === "function") {
        (timer as { unref: () => void }).unref();
      }
    }

    this.pending.set(event.requestId, { event, timer });
  }

  onResponse(event: VHNetworkResponseEvent): void {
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
      reqEvent?.params,
    );

    const previous = this.storedByKey.get(dedupeKey);
    let effectiveRequestId = event.requestId;

    if (previous) {
      // Remove any unsent events for the previous occurrence of this (method, url, status).
      this.removeQueuedByRequestId(previous.requestId);

      if (this.reuseRequestIdOnDedupe) {
        effectiveRequestId = previous.requestId;
      }
    }

    const normalizedReq = reqEvent
      ? { ...reqEvent, requestId: effectiveRequestId }
      : undefined;

    const normalizedRes: VHNetworkResponseEvent = {
      ...event,
      requestId: effectiveRequestId,
      ...(event.method === undefined && reqEvent?.method !== undefined
        ? { method: reqEvent.method }
        : {}),
      ...(event.url === undefined && reqEvent?.url !== undefined
        ? { url: reqEvent.url }
        : {}),
    };

    this.storedByKey.set(dedupeKey, {
      dedupeKey,
      requestId: effectiveRequestId,
      ...(normalizedReq ? { req: normalizedReq } : {}),
      res: normalizedRes,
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
  flushPendingOrphans(): void {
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
  getStoredEntries(): NetworkDedupeEntry[] {
    return [...this.storedByKey.values()];
  }

  clear(): void {
    for (const pendingEntry of this.pending.values()) {
      if (pendingEntry.timer) {
        clearTimeout(pendingEntry.timer);
      }
    }
    this.pending.clear();
    this.storedByKey.clear();
  }
}
