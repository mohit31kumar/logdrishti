# @logdrishti/node

A zero-runtime-dependency Node.js 22+ SDK. ESM, CommonJS and TypeScript declarations are generated together. This is an early-access SDK for self-hosted and authorized non-production LogDrishti installations. Do not use the free hosted pilot for customer workloads.

Build this repository using `pnpm install --frozen-lockfile && pnpm build`. For contributors, run the local-only mock demo:

```bash
node examples/sdk-local-demo.mjs
```

## Installation and integration

```bash
npm install @logdrishti/node
```

The verified early-access release is 0.2.1. For a reproducible test, pin it with npm install --save-exact @logdrishti/node@0.2.1. The [documentation](https://mohit31kumar.github.io/logdrishti/) includes a complete local quickstart. Create a write-only ingestion key in your LogDrishti dashboard and keep it in server-side environment variables. Use the API origin, not the dashboard URL. Never expose the ingestion key to the browser.

```ts
import { initialize, validateOptions } from "@logdrishti/node";

const options = {
  endpoint: process.env.LOGDRISHTI_ENDPOINT!,
  apiKey: process.env.LOGDRISHTI_API_KEY!,
  service: "backend",
  environment: "development",
};

// Optional: fail fast on invalid configuration during development.
validateOptions(options);
const monitoring = initialize(options);

console.log("Server started"); // Terminal output remains unchanged.
console.error(new Error("Example failure"));

// Explicit event; this does not itself write to the original terminal.
monitoring.log("info", "Sample event", { requestId: "test" });

// Within your existing application shutdown handler, after stopping new work:
await monitoring.shutdown({ timeoutMs: 5000 });
```

CommonJS: `const { initialize } = require("@logdrishti/node")`.

Importing the ordinary package does nothing. An explicit preload is available using `node --require @logdrishti/node/register server.cjs` or `node --import @logdrishti/node/register server.mjs`. Configure LOGDRISHTI_ENDPOINT, LOGDRISHTI_API_KEY, LOGDRISHTI_SERVICE, and LOGDRISHTI_ENVIRONMENT. LOGDRISHTI_ENABLED=false disables the preload. No automatic startup is performed when a required variable is absent.

One active client per process, including ESM and CJS imports; repeat initialization returns the same handle. After awaiting shutdown, it can be initialized again. Invalid initialization fails open (disabled client with diagnostic status); `validateOptions` throws sanitized configuration errors when explicitly called. `flush` makes a bounded best-effort attempt; it respects backoff. `resume` clears suspension/backoff for an operator-authorized retry. `getStats` reports counters, queue sizes and sanitized reasons. SDK_READY indicates implementation exists, not remote connectivity.

## Configuration

| Option                                        | Default                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| capture.console/stdout/stderr/errors/warnings | true                                                                                       |
| minimumLevel                                  | info                                                                                       |
| batchSize                                     | 100                                                                                        |
| flushIntervalMs                               | 1000                                                                                       |
| maxRequestBytes                               | 262144                                                                                     |
| maxEventBytes                                 | 32768                                                                                      |
| maxBufferBytes                                | 5242880 serialized bytes                                                                   |
| maxBufferEvents                               | 5000                                                                                       |
| requestTimeoutMs                              | 5000                                                                                       |
| retryMaxMs                                    | 60000 (Retry-After separately capped at 24 hours)                                          |
| heartbeatIntervalMs                           | 30000                                                                                      |
| diskBuffer.enabled                            | false                                                                                      |
| diskBuffer.maxBytes                           | 52428800                                                                                   |
| diskBuffer.directory                          | absolute OS temporary directory; choose private persistent storage explicitly for recovery |
| redaction.enabled / useDefaults               | true / true                                                                                |
| redaction.fields / literals                   | [] / []                                                                                    |
| redaction.replacement                         | [REDACTED]                                                                                 |

Service and environment tags must be non-secret. Endpoint is a base HTTPS URL, not the ingestion route. HTTP is permitted only for localhost/loopback development. Verified TLS is used; redirects are not followed.

Redaction supports case-insensitive field names, nested paths, literal strings, common credentials, and a configurable replacement. Custom executable regular expressions are intentionally not supported (avoids user-defined regex complexity on the capture hot path). Baseline redaction is configurable and cannot guarantee removal of every secret, particularly credentials formatted unconventionally or split across raw writes. Do not log authorization headers, request bodies, secrets, or environment dumps. Original local terminal output is deliberately not modified or redacted by this SDK.

Disk mode writes redacted event files under a scope hash for endpoint/key/service/environment/optional stable instance ID. Use a dedicated absolute directory per replica and retain the same scope/configuration for restart recovery. The directory must be private to the process user on POSIX. A lock rejects concurrent use; a dead same-host process lock can be recovered. Files pending acknowledgement survive ordinary process restarts, but filesystem power-loss durability is not guaranteed. The OS temporary directory can be cleaned externally. Rotating the key changes the spool scope. Clear or migrate old spools only through an explicit operator procedure. The disk cap accounts for serialized event files; filesystem metadata and temporary write overhead are additional. Liveness, queue and disk counters are diagnostic, not guarantees of persistence.

## Capture boundaries

Console methods log/info/debug/warn/error/trace/table/dir are intercepted; raw stdout/stderr writes are captured per write as bounded UTF-8 text, not a reconstructed terminal session. Console calls suppress their own synchronous underlying stream captures; warning/fatal monitoring may additionally report an independently observed process event. Third-party native writes bypassing Node streams and logs before startup are not covered. Table/complex object output is normalized, not a byte-perfect rendering. No process signal handlers or unhandledRejection handler are installed; uncaughtExceptionMonitor observes fatal errors without changing exit behavior. An immediate crash can lose even fatal events before asynchronous delivery/spooling. Explicit shutdown is recommended for graceful exit, and unref'd timers/sockets do not keep an idle host alive.

See [wire protocol](../../docs/sdk/phase-02.md).
