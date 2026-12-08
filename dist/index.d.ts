type VHLogLevel = "debug" | "info" | "warn" | "error";
interface VHBaseEvent {
    eventId: string;
    appName: string;
    timestamp: number;
}
interface VHLogEvent extends VHBaseEvent {
    type: "log";
    level: VHLogLevel;
    message: string;
    data?: Record<string, unknown>;
    fingerprint: string;
}
type VHHeaders = Record<string, string>;
type VHQueryParams = Record<string, string | number | boolean | null | undefined>;
interface VHNetworkRequestEvent extends VHBaseEvent {
    type: "network:req";
    requestId: string;
    /** HTTP request details */
    method: string;
    url: string;
    params?: VHQueryParams;
    headers?: VHHeaders;
    body?: unknown;
}
interface VHNetworkResponseEvent extends VHBaseEvent {
    type: "network:res";
    requestId: string;
    /** HTTP response details */
    method?: string;
    url?: string;
    status?: number;
    statusText?: string;
    headers?: VHHeaders;
    body?: unknown;
    durationMs?: number;
    error?: string;
}
type VHEvent = VHLogEvent | VHNetworkRequestEvent | VHNetworkResponseEvent;
interface VHTransportLike {
    sendBatch(events: VHEvent[]): Promise<void>;
    destroy(): Promise<void>;
    readonly connected?: boolean;
}
interface VHOptions {
    /** Name of the application sending logs/network events. */
    appName: string;
    /** VH Dev Helper server URL(s). Defaults to "http://localhost:4317". */
    serverUrl?: string | string[];
    /** Mirror vh.log.* calls to console. Defaults to true. */
    showConsoleOnLog?: boolean;
    /** Disable all logging, network capture, and socket connections (e.g. in production). */
    isDisabled?: boolean;
    /** Alias for !isDisabled. If false, client is disabled. */
    enabled?: boolean;
    /** Suppress internal [VH Client] transport connection logs. Defaults to false. */
    silent?: boolean;
    /**
     * Deduplicate repeated network requests by (method, url, status).
     * Same request + same status replaces the previous response; different status keeps both.
     * Defaults to true.
     */
    deduplicateNetwork?: boolean;
    /**
     * Reuse the same requestId for a (method, url, status) key across flushes so servers
     * that upsert by requestId also replace the previous response. Defaults to true.
     */
    reuseRequestIdOnDedupe?: boolean;
    /** Max events per batch sent to server. Defaults to 50. */
    maxBatchSize?: number;
    /** Interval in ms between automatic flushes. Defaults to 5000. */
    flushIntervalMs?: number;
    /** Max queued events kept in memory. Defaults to 5000. */
    maxQueueSize?: number;
    /** Max ms to wait for a matching response before flushing an orphaned request. Defaults to 30000. */
    pendingRequestTimeoutMs?: number;
    /** Optional custom transport factory (useful for testing). */
    transportFactory?: (serverUrl: string) => VHTransportLike;
}
interface VHNetworkRequestInput {
    requestId: string;
    method: string;
    url: string;
    params?: VHQueryParams;
    headers?: VHHeaders;
    body?: unknown;
}
interface VHNetworkResponseInput {
    requestId: string;
    method?: string;
    url?: string;
    status?: number;
    statusText?: string;
    headers?: VHHeaders;
    body?: unknown;
    durationMs?: number;
    error?: string;
}
interface VHNetworkStartInput {
    requestId?: string;
    method: string;
    url: string;
    params?: VHQueryParams;
    headers?: VHHeaders;
    body?: unknown;
}
interface VHNetworkEndInput {
    status?: number;
    statusText?: string;
    headers?: VHHeaders;
    body?: unknown;
    durationMs?: number;
    error?: string;
}
interface VHFetchOptions {
    /** Include request/response headers. Defaults to true. */
    captureHeaders?: boolean;
    /** Include request/response bodies. Defaults to true. */
    captureBody?: boolean;
    /** Max characters of response body to capture. Defaults to 16384. */
    maxBodyLength?: number;
    /** Optional filter; return false to skip logging a URL. */
    shouldCapture?: (url: string, method: string) => boolean;
}
interface VHAxiosConfigLike {
    url?: string;
    baseURL?: string;
    method?: string;
    params?: unknown;
    headers?: unknown;
    data?: unknown;
    metadata?: Record<string, unknown>;
}
interface VHAxiosResponseLike {
    status?: number;
    statusText?: string;
    headers?: unknown;
    data?: unknown;
    config?: VHAxiosConfigLike;
}
interface VHAxiosErrorLike {
    message?: string;
    config?: VHAxiosConfigLike;
    response?: VHAxiosResponseLike;
}
interface VHAxiosLike {
    interceptors: {
        request: {
            use(onFulfilled: (config: VHAxiosConfigLike) => VHAxiosConfigLike | Promise<VHAxiosConfigLike>, onRejected?: (error: unknown) => unknown): number;
            eject(id: number): void;
        };
        response: {
            use(onFulfilled: (response: VHAxiosResponseLike) => VHAxiosResponseLike | Promise<VHAxiosResponseLike>, onRejected?: (error: unknown) => unknown): number;
            eject(id: number): void;
        };
    };
}
interface VHInterceptConsoleOptions {
    /** Levels to intercept. Defaults to ["debug", "info", "warn", "error", "log"]. */
    levels?: Array<VHLogLevel | "log">;
}

interface NetworkDedupeEntry {
    dedupeKey: string;
    requestId: string;
    req?: VHNetworkRequestEvent;
    res: VHNetworkResponseEvent;
}

interface VHClient {
    log: Record<VHLogLevel, (message: string, data?: Record<string, unknown>) => void>;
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
/**
 * Creates a VH Dev Helper client for sending application logs and network events.
 */
declare function createVH(options: VHOptions): VHClient;

export { type NetworkDedupeEntry, type VHAxiosConfigLike, type VHAxiosErrorLike, type VHAxiosLike, type VHAxiosResponseLike, type VHClient, type VHEvent, type VHFetchOptions, type VHHeaders, type VHInterceptConsoleOptions, type VHLogEvent, type VHLogLevel, type VHNetworkEndInput, type VHNetworkRequestEvent, type VHNetworkRequestInput, type VHNetworkResponseEvent, type VHNetworkResponseInput, type VHNetworkStartInput, type VHOptions, type VHQueryParams, type VHTransportLike, createVH };
