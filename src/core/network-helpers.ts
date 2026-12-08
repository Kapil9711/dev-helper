import { createId } from "./id.js";
import type {
  VHAxiosConfigLike,
  VHAxiosErrorLike,
  VHAxiosLike,
  VHAxiosResponseLike,
  VHFetchOptions,
  VHHeaders,
  VHNetworkEndInput,
  VHNetworkRequestInput,
  VHNetworkResponseInput,
  VHNetworkStartInput,
  VHQueryParams,
} from "./types.js";

export interface VHNetworkSink {
  req(input: VHNetworkRequestInput): void;
  res(input: VHNetworkResponseInput): void;
}

function toHeadersRecord(headers: unknown): VHHeaders | undefined {
  if (!headers || typeof headers !== "object") {
    return undefined;
  }

  const record: VHHeaders = {};

  if (typeof (headers as Headers).forEach === "function") {
    (headers as Headers).forEach((value, key) => {
      record[key] = String(value);
    });
    return Object.keys(record).length > 0 ? record : undefined;
  }

  for (const [key, value] of Object.entries(
    headers as Record<string, unknown>,
  )) {
    if (value !== undefined && value !== null && typeof value !== "object") {
      record[key] = String(value);
    }
  }

  return Object.keys(record).length > 0 ? record : undefined;
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, maxLength)}...[truncated]`;
}

async function readFetchResponseBody(
  response: Response,
  maxBodyLength: number,
): Promise<unknown> {
  try {
    const cloned = response.clone();
    const contentType = cloned.headers.get("content-type") ?? "";
    const text = await cloned.text();

    if (!text) {
      return undefined;
    }

    if (contentType.includes("application/json")) {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        return truncateText(text, maxBodyLength);
      }
    }

    return truncateText(text, maxBodyLength);
  } catch {
    return undefined;
  }
}

function resolveAxiosUrl(config: VHAxiosConfigLike): string {
  const url = config.url ?? "";
  const baseURL = config.baseURL ?? "";

  if (!baseURL || /^https?:\/\//i.test(url)) {
    return url;
  }

  const cleanBase = baseURL.replace(/\/+$/, "");
  const cleanUrl = url.replace(/^\/+/, "");
  return cleanUrl ? `${cleanBase}/${cleanUrl}` : cleanBase;
}

/**
 * Starts tracking a network request and returns a finish callback that
 * automatically computes durationMs and emits the matching network:res event.
 */
export function startNetworkRequest(
  sink: VHNetworkSink,
  input: VHNetworkStartInput,
): (res?: VHNetworkEndInput) => void {
  const requestId = input.requestId ?? createId();
  const startedAt = Date.now();
  let finished = false;

  sink.req({
    requestId,
    method: input.method,
    url: input.url,
    ...(input.params !== undefined ? { params: input.params } : {}),
    ...(input.headers !== undefined ? { headers: input.headers } : {}),
    ...(input.body !== undefined ? { body: input.body } : {}),
  });

  return (res: VHNetworkEndInput = {}) => {
    if (finished) {
      return;
    }
    finished = true;

    sink.res({
      requestId,
      method: input.method,
      url: input.url,
      durationMs: res.durationMs ?? Date.now() - startedAt,
      ...(res.status !== undefined ? { status: res.status } : {}),
      ...(res.statusText !== undefined ? { statusText: res.statusText } : {}),
      ...(res.headers !== undefined ? { headers: res.headers } : {}),
      ...(res.body !== undefined ? { body: res.body } : {}),
      ...(res.error !== undefined ? { error: res.error } : {}),
    });
  };
}

/**
 * Wraps a fetch-compatible function to automatically capture requests,
 * responses, status codes, bodies, timings, and errors.
 */
export function wrapFetch(
  sink: VHNetworkSink,
  fetchImpl: typeof fetch = globalThis.fetch,
  options: VHFetchOptions = {},
): typeof fetch {
  if (typeof fetchImpl !== "function") {
    throw new Error("A valid fetch implementation is required");
  }

  const captureHeaders = options.captureHeaders ?? true;
  const captureBody = options.captureBody ?? true;
  const maxBodyLength = options.maxBodyLength ?? 16384;

  return async function vhWrappedFetch(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    const isRequestObj =
      typeof Request !== "undefined" && input instanceof Request;

    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : isRequestObj
            ? input.url
            : String(input);

    const method = (
      init?.method ??
      (isRequestObj ? input.method : undefined) ??
      "GET"
    ).toUpperCase();

    if (options.shouldCapture && !options.shouldCapture(url, method)) {
      return fetchImpl(input, init);
    }

    const reqHeaders = captureHeaders
      ? toHeadersRecord(
          init?.headers ?? (isRequestObj ? input.headers : undefined),
        )
      : undefined;

    let reqBody: unknown;
    if (captureBody && init?.body !== undefined) {
      if (typeof init.body === "string") {
        try {
          reqBody = JSON.parse(init.body) as unknown;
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
      ...(reqHeaders ? { headers: reqHeaders } : {}),
      ...(reqBody !== undefined ? { body: reqBody } : {}),
    });

    try {
      const response = await fetchImpl(input, init);
      const resHeaders = captureHeaders
        ? toHeadersRecord(response.headers)
        : undefined;
      const resBody = captureBody
        ? await readFetchResponseBody(response, maxBodyLength)
        : undefined;

      finish({
        status: response.status,
        statusText: response.statusText,
        ...(resHeaders ? { headers: resHeaders } : {}),
        ...(resBody !== undefined ? { body: resBody } : {}),
      });

      return response;
    } catch (error) {
      finish({
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  };
}

/**
 * Patches globalThis.fetch to automatically log all fetch calls and returns
 * a restore function to undo the patch.
 */
export function interceptGlobalFetch(
  sink: VHNetworkSink,
  options: VHFetchOptions = {},
): () => void {
  const originalFetch = globalThis.fetch;
  if (typeof originalFetch !== "function") {
    return () => {};
  }

  const wrapped = wrapFetch(sink, originalFetch.bind(globalThis), options);
  globalThis.fetch = wrapped;

  return () => {
    if (globalThis.fetch === wrapped) {
      globalThis.fetch = originalFetch;
    }
  };
}

/**
 * Attaches request and response interceptors to an Axios instance.
 * Returns an eject() function that removes both interceptors.
 */
export function attachAxiosInterceptors(
  sink: VHNetworkSink,
  axiosInstance: VHAxiosLike,
  options: VHFetchOptions = {},
): () => void {
  const captureHeaders = options.captureHeaders ?? true;

  const reqInterceptorId = axiosInstance.interceptors.request.use(
    (config: VHAxiosConfigLike) => {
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
        __vhUrl: url,
      };

      const headers = captureHeaders
        ? toHeadersRecord(config.headers)
        : undefined;

      sink.req({
        requestId,
        method,
        url,
        ...(config.params && typeof config.params === "object"
          ? { params: config.params as VHQueryParams }
          : {}),
        ...(headers ? { headers } : {}),
        ...(options.captureBody !== false && config.data !== undefined
          ? { body: config.data }
          : {}),
      });

      return config;
    },
  );

  const resInterceptorId = axiosInstance.interceptors.response.use(
    (response: VHAxiosResponseLike) => {
      const meta = response.config?.metadata;
      const requestId =
        typeof meta?.__vhRequestId === "string"
          ? meta.__vhRequestId
          : undefined;

      if (requestId) {
        const startedAt =
          typeof meta?.__vhStartedAt === "number"
            ? meta.__vhStartedAt
            : Date.now();
        const method =
          typeof meta?.__vhMethod === "string"
            ? meta.__vhMethod
            : response.config?.method?.toUpperCase();
        const url =
          typeof meta?.__vhUrl === "string"
            ? meta.__vhUrl
            : response.config
              ? resolveAxiosUrl(response.config)
              : undefined;

        const headers = captureHeaders
          ? toHeadersRecord(response.headers)
          : undefined;

        sink.res({
          requestId,
          ...(method ? { method } : {}),
          ...(url ? { url } : {}),
          ...(response.status !== undefined ? { status: response.status } : {}),
          ...(response.statusText !== undefined
            ? { statusText: response.statusText }
            : {}),
          ...(headers ? { headers } : {}),
          ...(options.captureBody !== false && response.data !== undefined
            ? { body: response.data }
            : {}),
          durationMs: Date.now() - startedAt,
        });
      }

      return response;
    },
    (error: unknown) => {
      const axiosError = error as VHAxiosErrorLike | undefined;
      const config = axiosError?.config ?? axiosError?.response?.config;
      const meta = config?.metadata;
      const requestId =
        typeof meta?.__vhRequestId === "string"
          ? meta.__vhRequestId
          : undefined;

      if (requestId) {
        const startedAt =
          typeof meta?.__vhStartedAt === "number"
            ? meta.__vhStartedAt
            : Date.now();
        const method =
          typeof meta?.__vhMethod === "string"
            ? meta.__vhMethod
            : config?.method?.toUpperCase();
        const url =
          typeof meta?.__vhUrl === "string"
            ? meta.__vhUrl
            : config
              ? resolveAxiosUrl(config)
              : undefined;
        const resp = axiosError?.response;
        const headers =
          captureHeaders && resp
            ? toHeadersRecord(resp.headers)
            : undefined;

        sink.res({
          requestId,
          ...(method ? { method } : {}),
          ...(url ? { url } : {}),
          ...(resp?.status !== undefined ? { status: resp.status } : {}),
          ...(resp?.statusText !== undefined
            ? { statusText: resp.statusText }
            : {}),
          ...(headers ? { headers } : {}),
          ...(options.captureBody !== false && resp?.data !== undefined
            ? { body: resp.data }
            : {}),
          durationMs: Date.now() - startedAt,
          error:
            axiosError?.message ??
            (error instanceof Error ? error.message : String(error)),
        });
      }

      return Promise.reject(error);
    },
  );

  return () => {
    axiosInstance.interceptors.request.eject(reqInterceptorId);
    axiosInstance.interceptors.response.eject(resInterceptorId);
  };
}
