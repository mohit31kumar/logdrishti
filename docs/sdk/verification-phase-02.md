# Phase 02 local verification

Performed on 2026-12-30 using Node 24 and pnpm 11.25.0.

| Check                                                   | Result                                   |
| ------------------------------------------------------- | ---------------------------------------- |
| Frozen-lockfile installation                            | PASS                                     |
| Build, ESLint and TypeScript checks                     | PASS for all 9 workspaces                |
| Prettier                                                | PASS                                     |
| SDK unit and local HTTP/child-process integration tests | PASS, 24 tests                           |
| Shared environment and protocol tests                   | PASS, 6 tests                            |
| API foundation tests                                    | PASS, 4 tests                            |
| ESM / CommonJS example imports                          | PASS                                     |
| Loopback mock demo                                      | PASS, 3 acknowledged and 0 dropped       |
| Real PostgreSQL/Redis and dashboard tests               | CI verification required for this commit |
| Production application or VPS deployment                | Not performed                            |

The SDK tests cover fail-open initialization, filter/severity, original terminal output and callbacks, exactly one console/underlying stream capture, ESM/CJS singleton, redaction before transport and disk, nested fields, interpolated secrets, configured disablement, safe serialization, UTF-8 and request caps, full ACK verification, stable retry IDs, rate limits, auth suspension, redirect rejection, timeouts, priority-based bounded queue, disk restart and abrupt-exit replay, multi-batch offline spool, preload, fatal exit semantics, and idle host exit.

Synthetic burst check: 10,000 representative manual events submitted in one synchronous loop without network delivery, default 5,000 event/5 MiB serialized payload queue. Measured 4,481 ms on the development environment (~2,231 events/s), 5,000 events retained (1,995,076 serialized bytes), 5,000 lower/equal-priority drops counted. This is an intentionally extreme offline burst and is **not** a production latency/throughput guarantee; real workload and memory profiling remain part of the staging pilot. JavaScript object overhead is not included in the byte counter.

All tests use fictional data and loopback mock services. The backend ingestion routes intentionally remain unimplemented.
