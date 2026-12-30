import {
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  setImmediate,
  clearImmediate,
} from "node:timers";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { installHooks, type Hooks } from "./capture.js";
import type { Config } from "./config.js";
import { createEventFactory, encodeEvent } from "./normalize.js";
import { BoundedQueue, batchOf } from "./queue.js";
import { DiskSpool } from "./spool.js";
import { control, deliver } from "./transport.js";
import {
  LEVELS,
  SDK_VERSION,
  type LogDrishtiClient,
  type LogLevel,
  type LogSource,
  type SdkStats,
} from "./types.js";
const SOURCES = ["console", "stdout", "stderr", "process", "adapter", "manual"];
function timeoutMs(input: number | undefined, defaultValue: number) {
  return input !== undefined && Number.isFinite(input)
    ? Math.min(30_000, Math.max(0, input))
    : defaultValue;
}
async function waitWithin<T>(
  promise: Promise<T>,
  ms: number,
): Promise<T | undefined> {
  if (ms <= 0) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
export class Client implements LogDrishtiClient {
  readonly instanceId: string;
  readonly sessionId = randomUUID();
  private active = true;
  private closed = false;
  private readonly queue: BoundedQueue;
  private readonly eventFactory: ReturnType<typeof createEventFactory>;
  private hooks: Hooks | undefined;
  private spool: DiskSpool | undefined;
  private diskInitialized = false;
  private diskFaulted = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private pumpTask: Promise<void> | undefined;
  private controlTask: Promise<void> | undefined;
  private shutdownTask: Promise<SdkStats> | undefined;
  private immediate: ReturnType<typeof setImmediate> | undefined;
  private protectedIds = new Set<string>();
  private captured = 0;
  private acknowledged = 0;
  private dropped = 0;
  private failures = 0;
  private suspended = false;
  private retryAt = 0;
  private attempts = 0;
  private lastError: string | undefined;
  private lastDiagnostic = 0;
  private sessionStarted = false;
  private readonly startedAt = new Date().toISOString();
  private readonly abort = new AbortController();
  constructor(
    private readonly config: Config,
    private readonly onClosed: () => void,
  ) {
    this.instanceId = config.instanceId ?? randomUUID();
    this.queue = new BoundedQueue(
      config.maxBufferEvents,
      config.maxBufferBytes,
    );
    this.eventFactory = createEventFactory(
      config,
      this.instanceId,
      this.sessionId,
    );
  }
  start() {
    this.hooks = installHooks(this.config, (level, source, ...args) =>
      this.capture(level, source, ...args),
    );
    this.timer = setInterval(() => {
      void this.pump();
    }, this.config.flushIntervalMs);
    this.timer.unref();
    this.heartbeatTimer = setInterval(
      () => this.heartbeat(),
      this.config.heartbeatIntervalMs,
    );
    this.heartbeatTimer.unref();
    // The first control request is asynchronous and never delays initialization.
    this.immediate = setImmediate(() => {
      this.immediate = undefined;
      this.heartbeat();
      void this.pump();
    });
    this.immediate.unref();
  }
  log(level: LogLevel, ...args: unknown[]) {
    this.capture(level, "manual", ...args);
  }
  capture(level: LogLevel, source: LogSource, ...args: unknown[]) {
    if (
      !this.active ||
      !LEVELS.includes(level) ||
      !SOURCES.includes(source) ||
      LEVELS.indexOf(level) < LEVELS.indexOf(this.config.minimumLevel)
    )
      return;
    try {
      const entry = encodeEvent(
        this.eventFactory(level, source, args),
        this.config.maxEventBytes,
      );
      if (!entry) {
        this.dropped++;
        return;
      }
      this.captured++;
      this.dropped += this.queue.add(entry, this.protectedIds);
      if (
        this.queue.length >= this.config.batchSize &&
        !this.pumpTask &&
        !this.immediate
      ) {
        this.immediate = setImmediate(() => {
          this.immediate = undefined;
          void this.pump();
        });
        this.immediate.unref();
      }
    } catch {
      this.dropped++;
      this.diagnostic("Log capture failed");
    }
  }
  private diagnostic(message: string) {
    this.lastError = message;
    if (!this.config.onDiagnostic || Date.now() - this.lastDiagnostic < 30000)
      return;
    this.lastDiagnostic = Date.now();
    try {
      if (this.hooks)
        this.hooks.withoutCapture(() => {
          void Promise.resolve(this.config.onDiagnostic?.(message)).catch(
            () => {},
          );
        });
      else
        void Promise.resolve(this.config.onDiagnostic(message)).catch(() => {});
    } catch {
      /* Never throw user callback failures. */
    }
  }
  private async initSpool() {
    if (this.diskInitialized || !this.config.diskBuffer.enabled) return;
    this.diskInitialized = true;
    const spool = new DiskSpool(this.config);
    try {
      await spool.open();
      this.spool = spool;
      this.dropped += spool.corrupt;
    } catch {
      await spool.close();
      this.diskFaulted = true;
      this.diagnostic("Disk buffer unavailable; using memory");
    }
  }
  private async spill() {
    const spool = this.spool;
    if (!spool || this.diskFaulted) return;
    // Bound each asynchronous filesystem pass to a batch. Capture stays synchronous but disk I/O never does.
    const entries = batchOf(
      this.queue.entries,
      this.config.batchSize,
      this.config.maxBufferBytes + 128,
    );
    this.protectedIds = new Set(entries.map((e) => e.event.eventId));
    try {
      for (const entry of entries) {
        if (this.closed || !(await spool.add(entry))) break;
        this.queue.remove(new Set([entry.event.eventId]));
      }
    } catch {
      this.diskFaulted = true;
      this.diagnostic("Disk buffer write failed; using memory");
    } finally {
      this.protectedIds.clear();
    }
  }
  private pump(): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.pumpTask) return this.pumpTask;
    this.pumpTask = this.runPump()
      .catch(() => {
        this.failures++;
        this.retryAt = Date.now() + this.config.retryMaxMs;
        this.diagnostic("SDK delivery failure");
      })
      .finally(() => {
        this.pumpTask = undefined;
      });
    return this.pumpTask;
  }
  private async runPump() {
    await this.initSpool();
    if (this.closed) return;
    await this.spill();
    if (this.closed || this.suspended || Date.now() < this.retryAt) return;
    const spool = this.spool;
    const before = spool?.corrupt ?? 0;
    const diskBatch = spool?.length
      ? await spool.peek(this.config.batchSize, this.config.maxRequestBytes)
      : [];
    this.dropped += (spool?.corrupt ?? 0) - before;
    if (this.closed) return;
    const fromDisk = diskBatch.length > 0;
    const batch = fromDisk
      ? diskBatch
      : batchOf(
          this.queue.entries,
          this.config.batchSize,
          this.config.maxRequestBytes,
        );
    if (!batch.length) return;
    const ids = new Set(batch.map((entry) => entry.event.eventId));
    if (!fromDisk) this.protectedIds = ids;
    try {
      const result = await deliver(this.config, batch, this.abort.signal);
      if (result.kind === "ok") {
        // On disk, deletion failure leaves the same stable IDs for retry/deduplication.
        if (fromDisk) await spool!.ack(ids);
        else this.queue.remove(ids);
        this.acknowledged += batch.length;
        this.retryAt = 0;
        this.attempts = 0;
      } else {
        this.failures++;
        this.diagnostic(result.reason);
        if (result.kind === "suspend") this.suspended = true;
        else {
          const cap = Math.min(
            this.config.retryMaxMs,
            1000 * 2 ** Math.min(this.attempts++, 16),
          );
          const delay = Math.max(
            50,
            Math.floor(cap / 2 + (Math.random() * cap) / 2),
            result.retryAfterMs ?? 0,
          );
          this.retryAt = Date.now() + delay;
        }
      }
    } finally {
      this.protectedIds.clear();
    }
  }
  private controlPayload() {
    const memory = process.memoryUsage();
    const cpu = process.cpuUsage();
    return {
      schemaVersion: 1,
      instanceId: this.instanceId,
      sessionId: this.sessionId,
      service: this.config.service,
      environment: this.config.environment,
      timestamp: new Date().toISOString(),
      startedAt: this.startedAt,
      sdkVersion: SDK_VERSION,
      metrics: {
        pid: process.pid,
        uptimeSeconds: process.uptime(),
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        heapTotalBytes: memory.heapTotal,
        cpuUserMicros: cpu.user,
        cpuSystemMicros: cpu.system,
      },
      queue: {
        memoryEvents: this.queue.length,
        diskEvents: this.spool?.length ?? 0,
        dropped: this.dropped,
      },
    };
  }
  private heartbeat() {
    if (!this.active || this.closed || this.suspended || this.controlTask)
      return;
    this.controlTask = (async () => {
      if (!this.sessionStarted) {
        const result = await control(
          this.config,
          "/api/v1/ingest/session/start",
          this.controlPayload(),
          this.abort.signal,
        );
        this.sessionStarted = result.kind === "ok";
        if (!this.sessionStarted || !this.active) return;
      }
      await control(
        this.config,
        "/api/v1/ingest/heartbeat",
        this.controlPayload(),
        this.abort.signal,
      );
    })()
      .catch(() => {})
      .finally(() => {
        this.controlTask = undefined;
      });
  }
  getStats(): SdkStats {
    return {
      active: this.active,
      queuedEvents: this.queue.length,
      queuedBytes: this.queue.bytes,
      diskEvents: this.spool?.length ?? 0,
      diskBytes: this.spool?.bytes ?? 0,
      captured: this.captured,
      acknowledged: this.acknowledged,
      dropped: this.dropped,
      failures: this.failures,
      suspended: this.suspended,
      diskEnabled: !!this.spool && !this.diskFaulted,
      ...(this.lastError ? { lastError: this.lastError } : {}),
    };
  }
  resume() {
    if (!this.active) return;
    this.suspended = false;
    this.attempts = 0;
    this.retryAt = 0;
    void this.pump();
    this.heartbeat();
  }
  async flush(options?: { timeoutMs?: number }): Promise<SdkStats> {
    const deadline = performance.now() + timeoutMs(options?.timeoutMs, 5000);
    // Drain deliverable data and spill pending memory to disk while offline, without bypassing retry delays.
    do {
      const previousMemory = this.queue.length;
      const previous = previousMemory + (this.spool?.length ?? 0);
      const previousAck = this.acknowledged;
      if (performance.now() >= deadline) break;
      await waitWithin(this.pump(), deadline - performance.now());
      const remaining = this.queue.length + (this.spool?.length ?? 0);
      const spooledProgress =
        !!this.spool &&
        !this.diskFaulted &&
        this.queue.length > 0 &&
        this.queue.length < previousMemory;
      if (!remaining || this.closed) break;
      if (this.suspended || Date.now() < this.retryAt) {
        if (spooledProgress) continue;
        break;
      }
      if (
        remaining >= previous &&
        previousAck === this.acknowledged &&
        !spooledProgress
      )
        break;
    } while (performance.now() < deadline);
    return this.getStats();
  }
  shutdown(options?: { timeoutMs?: number }): Promise<SdkStats> {
    if (this.shutdownTask) return this.shutdownTask;
    this.active = false;
    clearInterval(this.timer);
    clearInterval(this.heartbeatTimer);
    clearImmediate(this.immediate);
    this.hooks?.restore();
    this.shutdownTask = (async () => {
      const deadline = performance.now() + timeoutMs(options?.timeoutMs, 5000);
      try {
        await this.flush({
          timeoutMs: Math.max(0, deadline - performance.now()),
        });
        if (this.controlTask)
          await waitWithin(this.controlTask, deadline - performance.now());
        if (this.sessionStarted && deadline > performance.now()) {
          await waitWithin(
            control(
              this.config,
              "/api/v1/ingest/session/end",
              this.controlPayload(),
              this.abort.signal,
            ),
            deadline - performance.now(),
          );
        }
      } finally {
        this.closed = true;
        this.abort.abort();
        const finish = async () => {
          await this.pumpTask;
          await this.spool?.close();
        };
        const closing = finish().catch(() => {});
        await waitWithin(closing, deadline - performance.now());
        this.onClosed();
      }
      return this.getStats();
    })();
    return this.shutdownTask;
  }
}
