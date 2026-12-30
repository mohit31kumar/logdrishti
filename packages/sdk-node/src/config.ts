import { isAbsolute, resolve } from "node:path";
import { tmpdir } from "node:os";
import { LEVELS, type SdkOptions } from "./types.js";

const DEFAULTS = {
  minimumLevel: "info" as const,
  batchSize: 100,
  flushIntervalMs: 1000,
  maxRequestBytes: 256 * 1024,
  maxEventBytes: 32 * 1024,
  maxBufferBytes: 5 * 1024 * 1024,
  maxBufferEvents: 5000,
  requestTimeoutMs: 5000,
  retryMaxMs: 60000,
  heartbeatIntervalMs: 30000,
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function bounded(
  value: unknown,
  name: string,
  min: number,
  max: number,
  defaultValue: number,
): number {
  if (value === undefined) return defaultValue;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  )
    throw new Error("Invalid " + name);
  return value;
}
function bool(value: unknown, name: string, defaultValue: boolean) {
  if (value === undefined) return defaultValue;
  if (typeof value !== "boolean") throw new Error("Invalid " + name);
  return value;
}
function strings(value: unknown, name: string) {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.length > 100 ||
    !value.every(
      (v) => typeof v === "string" && v.length > 0 && v.length <= 1024,
    )
  )
    throw new Error("Invalid " + name);
  return [...value] as string[];
}
export function normalizeOptions(input: SdkOptions) {
  if (!input || typeof input !== "object")
    throw new Error("SDK options required");
  let endpoint: URL;
  try {
    endpoint = new URL(input.endpoint);
  } catch {
    throw new Error("Invalid endpoint");
  }
  if (
    endpoint.protocol !== "https:" &&
    !(
      endpoint.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)
    )
  )
    throw new Error(
      "Endpoint must use HTTPS (HTTP is allowed for loopback development only)",
    );
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  )
    throw new Error(
      "Endpoint must not include credentials, query parameters or fragments",
    );
  if (
    ![input.apiKey, input.service, input.environment].every(
      (v) => typeof v === "string" && v.trim().length > 0,
    )
  )
    throw new Error("API key, service and environment are required");
  if (
    input.apiKey.length > 1024 ||
    /[^\x21-\x7e]/.test(input.apiKey) ||
    input.service.length > 128 ||
    input.environment.length > 128
  )
    throw new Error("Invalid API key, service or environment length");
  if (input.instanceId !== undefined && !uuid.test(input.instanceId))
    throw new Error("Invalid instanceId");
  const minimumLevel = input.minimumLevel ?? DEFAULTS.minimumLevel;
  if (!LEVELS.includes(minimumLevel)) throw new Error("Invalid minimumLevel");
  const maxRequestBytes = bounded(
    input.maxRequestBytes,
    "maxRequestBytes",
    4096,
    256 * 1024,
    DEFAULTS.maxRequestBytes,
  );
  const maxEventBytes = bounded(
    input.maxEventBytes,
    "maxEventBytes",
    1024,
    maxRequestBytes - 128,
    Math.min(DEFAULTS.maxEventBytes, maxRequestBytes - 128),
  );
  const maxBufferBytes = bounded(
    input.maxBufferBytes,
    "maxBufferBytes",
    maxEventBytes,
    50 * 1024 * 1024,
    Math.max(DEFAULTS.maxBufferBytes, maxEventBytes),
  );
  const replacement = input.redaction?.replacement ?? "[REDACTED]";
  if (
    typeof replacement !== "string" ||
    !replacement ||
    replacement.length > 128
  )
    throw new Error("Invalid redaction replacement");
  const directory =
    input.diskBuffer?.directory ?? resolve(tmpdir(), "logdrishti-spool");
  if (typeof directory !== "string" || !isAbsolute(directory))
    throw new Error("Disk buffer directory must be absolute");
  return {
    endpoint: endpoint.toString().replace(/\/$/, ""),
    apiKey: input.apiKey,
    service: input.service,
    environment: input.environment,
    instanceId: input.instanceId,
    minimumLevel,
    capture: {
      console: bool(input.capture?.console, "capture.console", true),
      stdout: bool(input.capture?.stdout, "capture.stdout", true),
      stderr: bool(input.capture?.stderr, "capture.stderr", true),
      errors: bool(input.capture?.errors, "capture.errors", true),
      warnings: bool(input.capture?.warnings, "capture.warnings", true),
    },
    redaction: {
      enabled: bool(input.redaction?.enabled, "redaction.enabled", true),
      useDefaults: bool(
        input.redaction?.useDefaults,
        "redaction.useDefaults",
        true,
      ),
      fields: strings(input.redaction?.fields, "redaction.fields"),
      literals: strings(input.redaction?.literals, "redaction.literals"),
      replacement,
    },
    diskBuffer: {
      enabled: bool(input.diskBuffer?.enabled, "diskBuffer.enabled", false),
      directory,
      maxBytes: bounded(
        input.diskBuffer?.maxBytes,
        "diskBuffer.maxBytes",
        maxEventBytes,
        50 * 1024 * 1024,
        50 * 1024 * 1024,
      ),
    },
    batchSize: bounded(
      input.batchSize,
      "batchSize",
      1,
      100,
      DEFAULTS.batchSize,
    ),
    flushIntervalMs: bounded(
      input.flushIntervalMs,
      "flushIntervalMs",
      10,
      60000,
      DEFAULTS.flushIntervalMs,
    ),
    maxRequestBytes,
    maxEventBytes,
    maxBufferBytes,
    maxBufferEvents: bounded(
      input.maxBufferEvents,
      "maxBufferEvents",
      1,
      5000,
      DEFAULTS.maxBufferEvents,
    ),
    requestTimeoutMs: bounded(
      input.requestTimeoutMs,
      "requestTimeoutMs",
      50,
      30000,
      DEFAULTS.requestTimeoutMs,
    ),
    retryMaxMs: bounded(
      input.retryMaxMs,
      "retryMaxMs",
      100,
      60000,
      DEFAULTS.retryMaxMs,
    ),
    heartbeatIntervalMs: bounded(
      input.heartbeatIntervalMs,
      "heartbeatIntervalMs",
      100,
      300000,
      DEFAULTS.heartbeatIntervalMs,
    ),
    onDiagnostic:
      typeof input.onDiagnostic === "function" ? input.onDiagnostic : undefined,
  };
}
export type Config = ReturnType<typeof normalizeOptions>;
export function validateOptions(input: SdkOptions): void {
  normalizeOptions(input);
}
