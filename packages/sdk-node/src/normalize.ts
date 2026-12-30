import { formatWithOptions, types } from "node:util";
import { randomUUID } from "node:crypto";
import type { Config } from "./config.js";
import type { LogEvent, LogLevel, LogSource } from "./types.js";

const DEFAULT_FIELDS = [
  "password",
  "passwd",
  "pwd",
  "authorization",
  "cookie",
  "set-cookie",
  "access_token",
  "refresh_token",
  "token",
  "api_key",
  "apikey",
  "secret",
  "client_secret",
  "credit_card",
  "private_key",
];
const canonical = (key: string) => key.toLowerCase().replace(/[_-]/g, "");
const LIMIT = 32768;
const trim = (s: string, n = LIMIT) =>
  s.length > n ? s.slice(0, n - 1) + "…" : s;
export function makeRedactor(config: Config) {
  const rules = config.redaction;
  const defaults = rules.useDefaults ? DEFAULT_FIELDS : [];
  const fieldNames = new Set(
    [...defaults, ...rules.fields.filter((f) => !f.includes("."))].map(
      canonical,
    ),
  );
  const paths = new Set(
    rules.fields
      .filter((f) => f.includes("."))
      .map((f) => f.split(".").map(canonical).join(".")),
  );
  // API key itself is always protected when redaction is enabled.
  const literals = [...new Set([config.apiKey, ...rules.literals])].sort(
    (a, b) => b.length - a.length,
  );
  const keys = [...defaults, ...rules.fields.filter((f) => !f.includes("."))]
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const keyValue = keys
    ? new RegExp(
        `(["']?(?:${keys})["']?\\s*[:=]\\s*)(?:"[^"\\r\\n]*"?|'[^'\\r\\n]*'?|[^,;\\s}\\]]+)`,
        "gi",
      )
    : undefined;
  const replacement = rules.replacement;
  function text(value: string): string {
    let s = trim(value);
    if (!rules.enabled) return s;
    for (const literal of literals)
      if (literal) s = trim(s.replaceAll(literal, () => replacement));
    if (rules.useDefaults) {
      s = s.replace(
        /(\b(?:authorization|cookie|set-cookie)\s*[:=]\s*)[^\r\n]*/gi,
        (_m, prefix: string) => prefix + replacement,
      );
      s = s.replace(
        /\b(?:Bearer|Basic)\s+[^\s,;"'}\]]+/gi,
        (v) => v.split(/\s+/)[0] + " " + replacement,
      );
      s = s.replace(
        /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
        () => replacement,
      );
      s = s.replace(
        /\b([a-z][a-z\d+.-]*:\/\/)[^\s/@]+:[^\s/@]+@/gi,
        (_m, prefix: string) => prefix + replacement + "@",
      );
      s = s.replace(
        /-----BEGIN [^-\r\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\r\n]*PRIVATE KEY-----|$)/g,
        () => replacement,
      );
    }
    if (keyValue)
      s = s.replace(keyValue, (_m, prefix: string) => prefix + replacement);
    // A redaction replacement can expand content, so bound output again.
    return trim(s);
  }
  function sensitive(key: string, path: string[]) {
    return (
      rules.enabled &&
      (fieldNames.has(canonical(key)) ||
        paths.has([...path, key].map(canonical).join(".")))
    );
  }
  function own(object: object, key: string): unknown {
    try {
      const d = Object.getOwnPropertyDescriptor(object, key);
      return d && "value" in d ? d.value : undefined;
    } catch {
      return undefined;
    }
  }
  function error(value: unknown): LogEvent["error"] | undefined {
    if (!types.isNativeError(value) || types.isProxy(value)) return undefined;
    const rawName = own(value, "name");
    const rawMessage = own(value, "message");
    const rawStack = own(value, "stack");
    return {
      name: text(typeof rawName === "string" ? rawName : "Error"),
      message: text(typeof rawMessage === "string" ? rawMessage : ""),
      ...(typeof rawStack === "string" ? { stack: text(rawStack) } : {}),
    };
  }
  function value(
    input: unknown,
    path: string[] = [],
    depth = 0,
    seen = new WeakSet<object>(),
    budget = { remaining: 30_000 },
  ): unknown {
    if (budget.remaining <= 0) return "[Truncated]";
    budget.remaining -= 32;
    if (typeof input === "string") {
      const result = text(
        input.slice(
          0,
          Math.min(8192, budget.remaining > 0 ? budget.remaining : 0),
        ),
      );
      budget.remaining -= result.length;
      return result;
    }
    if (
      input === null ||
      typeof input === "boolean" ||
      typeof input === "number"
    )
      return typeof input === "number" && !Number.isFinite(input)
        ? String(input)
        : input;
    if (typeof input === "bigint") return String(input) + "n";
    if (typeof input === "undefined") return "[undefined]";
    if (typeof input === "symbol" || typeof input === "function")
      return "[Unsupported value]";
    if (types.isProxy(input)) return "[Proxy]";
    if (depth >= 5) return "[Depth limit]";
    if (seen.has(input)) return "[Circular]";
    seen.add(input);
    try {
      const e = error(input);
      if (e) return e;
      if (
        Buffer.isBuffer(input) ||
        ArrayBuffer.isView(input) ||
        types.isAnyArrayBuffer(input)
      )
        return "[Binary data omitted]";
      if (types.isDate(input))
        return Number.isFinite(Date.prototype.getTime.call(input))
          ? Date.prototype.toISOString.call(input)
          : "[Invalid date]";
      if (Array.isArray(input)) {
        const array: unknown[] = [];
        for (
          let i = 0;
          i < Math.min(input.length, 30) && budget.remaining > 0;
          i++
        )
          array.push(
            value(
              own(input, String(i)),
              [...path, String(i)],
              depth + 1,
              seen,
              budget,
            ),
          );
        return array;
      }
      const out: Record<string, unknown> = Object.create(null);
      let count = 0;
      // Iteration avoids building an unbounded array of property descriptors.
      for (const key in input) {
        if (count++ >= 40 || budget.remaining <= 0) break;
        if (!Object.prototype.hasOwnProperty.call(input, key)) continue;
        const outputKey = text(trim(key, 256));
        budget.remaining -= outputKey.length;
        const d = Object.getOwnPropertyDescriptor(input, key);
        out[outputKey] = sensitive(key, path)
          ? replacement
          : !d || !("value" in d)
            ? "[Getter omitted]"
            : value(d.value, [...path, key], depth + 1, seen, budget);
      }
      return out;
    } catch {
      return "[Unserializable]";
    } finally {
      seen.delete(input);
    }
  }
  return { text, value, error };
}
export function createEventFactory(
  config: Config,
  instanceId: string,
  sessionId: string,
) {
  const redactor = makeRedactor(config);
  let sequence = 0;
  return (level: LogLevel, source: LogSource, args: unknown[]): LogEvent => {
    const safe = args
      .slice(0, 20)
      .map((a, i) =>
        i === 0 && typeof a === "string" ? trim(a, 8192) : redactor.value(a),
      );
    const firstError = args.slice(0, 20).map(redactor.error).find(Boolean);
    let message: string;
    try {
      message = redactor.text(
        formatWithOptions(
          {
            customInspect: false,
            getters: false,
            depth: 5,
            maxArrayLength: 30,
            maxStringLength: 8192,
            breakLength: Infinity,
            colors: false,
          },
          ...safe,
        ),
      );
    } catch {
      message = "[Unserializable log]";
    }
    return {
      schemaVersion: 1,
      eventId: randomUUID(),
      timestamp: new Date().toISOString(),
      level,
      source,
      message,
      instanceId,
      sessionId,
      sequence: sequence++,
      service: config.service,
      environment: config.environment,
      ...(firstError ? { error: firstError } : {}),
    };
  };
}
export interface EncodedEvent {
  event: LogEvent;
  json: string;
  bytes: number;
}
export function encodeEvent(
  event: LogEvent,
  maxBytes: number,
): EncodedEvent | undefined {
  // Trim optional data before message to guarantee valid JSON under the UTF-8 cap.
  let normalized = { ...event };
  const encode = () => JSON.stringify(normalized);
  let json = encode();
  if (Buffer.byteLength(json) > maxBytes && normalized.error) {
    normalized = {
      ...normalized,
      error: {
        name: normalized.error.name.slice(0, 128),
        message: normalized.error.message.slice(0, 512),
      },
    };
    json = encode();
  }
  if (Buffer.byteLength(json) > maxBytes) {
    delete normalized.context;
    delete normalized.error;
    json = encode();
  }
  while (Buffer.byteLength(json) > maxBytes && normalized.message.length > 0) {
    normalized.message = normalized.message.slice(
      0,
      Math.floor(normalized.message.length / 2),
    );
    json = encode();
  }
  const bytes = Buffer.byteLength(json);
  return bytes <= maxBytes ? { event: normalized, json, bytes } : undefined;
}
