import { randomUUID } from "node:crypto";
import { Client } from "./client.js";
import { normalizeOptions, validateOptions } from "./config.js";
import {
  SDK_READY,
  SDK_VERSION,
  type LogDrishtiClient,
  type SdkOptions,
  type SdkStats,
} from "./types.js";

export { SDK_READY, SDK_VERSION, validateOptions };
export type {
  SdkOptions,
  LogDrishtiClient,
  LogLevel,
  LogSource,
  LogEvent,
  SdkStats,
} from "./types.js";
const SLOT = Symbol.for("logdrishti.node.client.v1");
const globalSlot = globalThis as typeof globalThis &
  Record<symbol, LogDrishtiClient | undefined>;
function disabled(): LogDrishtiClient {
  const stats: SdkStats = {
    active: false,
    queuedEvents: 0,
    queuedBytes: 0,
    diskEvents: 0,
    diskBytes: 0,
    captured: 0,
    acknowledged: 0,
    dropped: 0,
    failures: 1,
    suspended: false,
    diskEnabled: false,
    lastError: "SDK initialization failed",
  };
  return {
    instanceId: randomUUID(),
    sessionId: randomUUID(),
    log() {},
    capture() {},
    resume() {},
    getStats() {
      return { ...stats };
    },
    async flush() {
      return { ...stats };
    },
    async shutdown() {
      return { ...stats };
    },
  };
}
/** Importing does nothing. Explicit initialization is fail-open and process-local.
 * Use validateOptions() for strict startup-time configuration validation.
 */
export function initialize(options: SdkOptions): LogDrishtiClient {
  const existing = globalSlot[SLOT];
  if (existing) return existing;
  try {
    const config = normalizeOptions(options);
    const client = new Client(config, () => {
      if (globalSlot[SLOT] === client) delete globalSlot[SLOT];
    });
    client.start();
    globalSlot[SLOT] = client;
    return client;
  } catch {
    try {
      void Promise.resolve(
        options?.onDiagnostic?.("SDK initialization failed"),
      ).catch(() => {});
    } catch {
      /* No host failure. */
    }
    return disabled();
  }
}
