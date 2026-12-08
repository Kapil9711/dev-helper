import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import type { VHLogLevel } from "./types.js";

/**
 * Deterministically serializes arbitrary values, safely handling circular
 * references, Error instances, Dates, BigInts, Maps, and Sets.
 */
export function stableStringify(
  value: unknown,
  seen: WeakSet<object> = new WeakSet(),
): string {
  if (value === null || value === undefined) {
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
        Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString(),
      );
    }

    if (value instanceof RegExp) {
      return JSON.stringify(value.toString());
    }

    if (value instanceof Error) {
      const errorRecord: Record<string, unknown> = {
        name: value.name,
        message: value.message,
        ...(value.stack ? { stack: value.stack } : {}),
      };
      for (const key of Object.keys(value)) {
        errorRecord[key] = (value as unknown as Record<string, unknown>)[key];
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
      const entries = [...value.entries()].sort(([a], [b]) =>
        String(a).localeCompare(String(b)),
      );
      return stableStringify(Object.fromEntries(entries), seen);
    }

    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();

    return `{${keys
      .map(
        (key) =>
          `${JSON.stringify(key)}:${stableStringify(record[key], seen)}`,
      )
      .join(",")}}`;
  } finally {
    seen.delete(value);
  }
}

/**
 * Creates a deterministic SHA-256 fingerprint for a log event.
 */
export async function createFingerprint(
  level: VHLogLevel,
  message: string,
  data?: Record<string, unknown>,
): Promise<string> {
  const input = stableStringify({
    level,
    message,
    data: data ?? null,
  });

  return bytesToHex(sha256(utf8ToBytes(input)));
}
