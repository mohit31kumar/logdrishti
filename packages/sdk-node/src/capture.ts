import type { Config } from "./config.js";
import type { LogLevel, LogSource } from "./types.js";
type Sink = (level: LogLevel, source: LogSource, ...args: unknown[]) => void;
export interface Hooks {
  restore(): void;
  withoutCapture<T>(fn: () => T): T;
}
export function installHooks(config: Config, sink: Sink): Hooks {
  const restorers: (() => void)[] = [];
  let depth = 0;
  let active = true;
  function withoutCapture<T>(fn: () => T): T {
    depth++;
    try {
      return fn();
    } finally {
      depth--;
    }
  }
  function emit(level: LogLevel, source: LogSource, ...args: unknown[]) {
    if (active && depth === 0)
      withoutCapture(() => {
        try {
          sink(level, source, ...args);
        } catch {
          /* Never break application logging. */
        }
      });
  }
  const methods = {
    log: "info",
    info: "info",
    debug: "debug",
    warn: "warn",
    error: "error",
    trace: "trace",
    table: "info",
    dir: "info",
  } as const;
  try {
    if (config.capture.console)
      for (const [name, level] of Object.entries(methods) as [
        keyof typeof methods,
        LogLevel,
      ][]) {
        const original = console[name] as (...args: unknown[]) => unknown;
        if (typeof original !== "function") continue;
        const wrapped = function (this: unknown, ...args: unknown[]) {
          emit(level, "console", ...args);
          return withoutCapture(() => Reflect.apply(original, this, args));
        };
        // Console's signatures vary; preserve actual runtime calling convention.
        Object.defineProperty(console, name, {
          ...Object.getOwnPropertyDescriptor(console, name),
          value: wrapped,
        });
        restorers.push(() => {
          if (console[name] === wrapped)
            Object.defineProperty(console, name, {
              ...Object.getOwnPropertyDescriptor(console, name),
              value: original,
            });
        });
      }
    for (const [stream, enabled, source, level] of [
      [process.stdout, config.capture.stdout, "stdout", "info"],
      [process.stderr, config.capture.stderr, "stderr", "error"],
    ] as const) {
      if (!enabled) continue;
      const original = stream.write;
      const wrapped = function (this: typeof stream, ...args: unknown[]) {
        const chunk = args[0];
        if (
          depth === 0 &&
          (typeof chunk === "string" ||
            Buffer.isBuffer(chunk) ||
            chunk instanceof Uint8Array)
        ) {
          try {
            const message =
              typeof chunk === "string"
                ? chunk.slice(0, 32768)
                : Buffer.from(chunk.subarray(0, 32768)).toString("utf8");
            emit(level, source, message);
          } catch {
            /* Ignore exotic inputs; original write still runs. */
          }
        }
        return Reflect.apply(original, this, args);
      };
      stream.write = wrapped as typeof stream.write;
      restorers.push(() => {
        if (stream.write === wrapped) stream.write = original;
      });
    }
    if (config.capture.warnings) {
      const listener = (warning: Error) => emit("warn", "process", warning);
      process.on("warning", listener);
      restorers.push(() => process.removeListener("warning", listener));
    }
    if (config.capture.errors) {
      const listener = (error: Error, origin: string) =>
        emit("fatal", "process", error, { origin });
      process.on("uncaughtExceptionMonitor", listener);
      restorers.push(() =>
        process.removeListener("uncaughtExceptionMonitor", listener),
      );
    }
  } catch (e) {
    active = false;
    for (const restore of restorers.reverse())
      try {
        restore();
      } catch {
        /* Best effort. */
      }
    throw e;
  }
  return {
    withoutCapture,
    restore() {
      active = false;
      for (const restore of restorers.reverse())
        try {
          restore();
        } catch {
          /* Do not clobber subsequent host patches. */
        }
    },
  };
}
