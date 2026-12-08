import type { VHEvent } from "./types.js";

export interface BatcherOptions {
  maxBatchSize?: number;
  flushIntervalMs?: number;
  maxQueueSize?: number;
  onFlush: (events: VHEvent[]) => Promise<void>;
}

/**
 * Buffers events in memory and flushes them in batches on an interval
 * or when maxBatchSize is reached.
 */
export class EventBatcher {
  private queue: VHEvent[] = [];
  private readonly maxBatchSize: number;
  private readonly flushIntervalMs: number;
  private readonly maxQueueSize: number;
  private readonly onFlush: BatcherOptions["onFlush"];

  private timer: ReturnType<typeof setInterval> | undefined;
  private activeFlush: Promise<void> | null = null;
  private flushRequested = false;
  private destroyed = false;

  constructor(options: BatcherOptions) {
    this.maxBatchSize = options.maxBatchSize ?? 50;
    this.flushIntervalMs = options.flushIntervalMs ?? 5000;
    this.maxQueueSize = options.maxQueueSize ?? 5000;
    this.onFlush = options.onFlush;

    this.timer = setInterval(() => {
      void this.flush();
    }, this.flushIntervalMs);

    // Avoid keeping Node.js processes alive solely for background log flushing.
    if (
      this.timer &&
      typeof (this.timer as { unref?: () => void }).unref === "function"
    ) {
      (this.timer as { unref: () => void }).unref();
    }
  }

  enqueue(event: VHEvent): boolean {
    if (this.destroyed) {
      return false;
    }

    if (this.queue.length >= this.maxQueueSize) {
      // Drop the oldest queued event to keep memory bounded.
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
  removeWhere(predicate: (event: VHEvent) => boolean): number {
    if (this.queue.length === 0) {
      return 0;
    }

    const nextQueue: VHEvent[] = [];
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
  async flush(): Promise<void> {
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

  private async runFlushLoop(): Promise<void> {
    do {
      this.flushRequested = false;

      if (this.queue.length === 0) {
        break;
      }

      const batch = this.queue.splice(0, this.maxBatchSize);

      try {
        await this.onFlush(batch);
      } catch {
        // Restore failed events to the front of the queue.
        this.queue.unshift(...batch);

        if (this.queue.length > this.maxQueueSize) {
          // Drop oldest events from the front to preserve the newest events.
          this.queue.splice(0, this.queue.length - this.maxQueueSize);
        }

        break;
      }
    } while (
      this.flushRequested ||
      this.queue.length >= this.maxBatchSize ||
      (this.destroyed && this.queue.length > 0)
    );
  }

  async destroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }

    this.destroyed = true;
    await this.flush();
  }

  get size(): number {
    return this.queue.length;
  }
}
