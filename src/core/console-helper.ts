import type { VHInterceptConsoleOptions, VHLogLevel } from "./types.js";

type ConsoleMethodName = VHLogLevel | "log";
type LogWriter = Record<
  VHLogLevel,
  (message: string, data?: Record<string, unknown>) => void
>;

function formatConsoleArgs(args: unknown[]): {
  message: string;
  data?: Record<string, unknown>;
} {
  if (args.length === 0) {
    return { message: "" };
  }

  const [first, ...rest] = args;

  if (typeof first === "string") {
    if (rest.length === 0) {
      return { message: first };
    }
    if (
      rest.length === 1 &&
      rest[0] !== null &&
      typeof rest[0] === "object" &&
      !Array.isArray(rest[0]) &&
      !(rest[0] instanceof Error)
    ) {
      return { message: first, data: rest[0] as Record<string, unknown> };
    }
    return { message: first, data: { args: rest } };
  }

  if (first instanceof Error) {
    return {
      message: first.message || first.name,
      data: {
        name: first.name,
        stack: first.stack,
        ...(rest.length > 0 ? { args: rest } : {}),
      },
    };
  }

  let message: string;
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
    ...(rest.length > 0 ? { data: { args: rest } } : {}),
  };
}

/**
 * Intercepts global console methods and forwards them to vh.log.*,
 * guarding against re-entrancy when showConsoleOnLog is enabled.
 * Returns a restore() function.
 */
export function interceptGlobalConsole(
  log: LogWriter,
  options: VHInterceptConsoleOptions = {},
): () => void {
  const levels: ConsoleMethodName[] = options.levels ?? [
    "debug",
    "info",
    "warn",
    "error",
    "log",
  ];

  const originals = new Map<
    ConsoleMethodName,
    (...args: unknown[]) => void
  >();
  let inInterceptor = false;

  for (const methodName of levels) {
    const original = console[methodName];
    originals.set(methodName, original);

    const targetLevel: VHLogLevel =
      methodName === "log" ? "info" : methodName;

    console[methodName] = (...args: unknown[]) => {
      if (inInterceptor) {
        original.apply(console, args);
        return;
      }

      // Skip internal VH transport messages to avoid feedback loops.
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
