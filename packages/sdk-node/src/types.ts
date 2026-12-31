export const SDK_VERSION = "0.2.1";
export const SDK_READY = true as const;
export const LEVELS = [
  "trace",
  "debug",
  "info",
  "warn",
  "error",
  "fatal",
] as const;
export type LogLevel = (typeof LEVELS)[number];
export type LogSource =
  "console" | "stdout" | "stderr" | "process" | "adapter" | "manual";
export interface LogEvent {
  schemaVersion: 1;
  eventId: string;
  timestamp: string;
  level: LogLevel;
  source: LogSource;
  message: string;
  instanceId: string;
  sessionId: string;
  sequence: number;
  service: string;
  environment: string;
  context?: Record<string, unknown>;
  error?: { name: string; message: string; stack?: string };
}
export interface SdkOptions {
  endpoint: string;
  apiKey: string;
  service: string;
  environment: string;
  /** Stable UUID for this replica if desired; otherwise generated on initialization. */
  instanceId?: string;
  capture?: {
    console?: boolean;
    stdout?: boolean;
    stderr?: boolean;
    errors?: boolean;
    warnings?: boolean;
  };
  redaction?: {
    enabled?: boolean;
    useDefaults?: boolean;
    fields?: string[];
    replacement?: string;
    /** Optional exact literal strings (not executable regexes). */ literals?: string[];
  };
  diskBuffer?: { enabled?: boolean; maxBytes?: number; directory?: string };
  minimumLevel?: LogLevel;
  batchSize?: number;
  flushIntervalMs?: number;
  maxRequestBytes?: number;
  maxEventBytes?: number;
  maxBufferBytes?: number;
  maxBufferEvents?: number;
  requestTimeoutMs?: number;
  retryMaxMs?: number;
  heartbeatIntervalMs?: number;
  /** Opt-in warning messages, delivered through a callback isolated from capture. */
  onDiagnostic?: (message: string) => void;
}
export interface SdkStats {
  active: boolean;
  queuedEvents: number;
  queuedBytes: number;
  diskEvents: number;
  diskBytes: number;
  captured: number;
  acknowledged: number;
  dropped: number;
  failures: number;
  suspended: boolean;
  diskEnabled: boolean;
  lastError?: string;
}
export interface LogDrishtiClient {
  readonly instanceId: string;
  readonly sessionId: string;
  log(level: LogLevel, ...args: unknown[]): void;
  capture(level: LogLevel, source: LogSource, ...args: unknown[]): void;
  flush(options?: { timeoutMs?: number }): Promise<SdkStats>;
  shutdown(options?: { timeoutMs?: number }): Promise<SdkStats>;
  resume(): void;
  getStats(): SdkStats;
}
