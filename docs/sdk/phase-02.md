# Phase 02 — Core Node SDK and wire contract

**Historical implementation milestone with protocol details.** The implementation boundary below describes Phase 02, not the current platform. Published packages and implemented server endpoints are documented in the [Node SDK](../../packages/sdk-node/README.md) and [current API reference](../guides/platform.md).

## Implementation boundary

Core capture, normalization, filtering, configurable redaction, bounded buffering, optional asynchronous disk spool, HTTP delivery, retries, session and heartbeat signals, and process lifecycle safety are implemented. Express and Socket.IO adapters, platform identity, tenant enforcement, real server-side ingestion, PostgreSQL event persistence, retention and live SSE await their planned phases. The platform returns 404 on ingestion routes until those controls exist. All packages remain unpublished.

## Wire protocol v1

Every request is POST over HTTPS (loopback HTTP allowed in development) with `Authorization: Bearer <scoped-key>` and `Content-Type: application/json`. A request timeout covers the entire exchange; no redirects are followed. The API key identifies the authorized tenant/project/environment/service on the eventual server. Client-supplied service/environment labels cannot grant access.

### POST /api/v1/ingest/logs

Body: `{"logs":[LogEvent, ...]}`. Each event follows the shared Zod logEventSchema and contains schemaVersion=1, UUID eventId, UTC ISO timestamp, severity, source, message, instanceId, sessionId, sequence, service, environment and optional error data. SDK sends up to 100 events and at most 256 KiB serialized JSON per request; no event exceeds 32 KiB under defaults. Individual IDs and sessions remain stable across retries and disk recovery. The receiver must deduplicate by scoped event ID. A sequence describes capture order within a session, not global commit order.

The **only successful delivery ACK** is an HTTP 2xx response with JSON `{"acknowledgedEventIds":["uuid", ...]}` containing the exact set of IDs in that request. The backend must acknowledge only after durable transaction commit or verified duplicate detection. Empty/malformed/incomplete ACKs are retryable failures, never implicit success. Duplicate delivery is possible and expected; data is not guaranteed exactly once.

Network errors, invalid ACKs, HTTP 408/425/429/5xx are retryable using exponential backoff with jitter (60s default cap; Retry-After honored up to 24 hours). Other non-2xx responses, including 3xx/401/403/404/413, suspend log delivery until explicit resume or reinitialization. No HTTP response body or key is exposed in diagnostics. During suspension, capture continues subject to limits and optional disk spooling. The SDK does not open ports or accept remote commands.

### POST /api/v1/ingest/session/start, /heartbeat, /session/end

Body conforms to shared serviceSignalSchema: schemaVersion, instanceId/sessionId, service/environment, timestamp/startedAt, sdkVersion, process PID/uptime, RSS, heap, cumulative CPU microseconds and queue counters. These control messages use a separate single in-flight task and best-effort periodic delivery; session start repeats until a 2xx, heartbeat is emitted after start, graceful end is attempted on explicit shutdown. They are not stored in the event spool. Signals may arrive before or after logs; the server must tolerate reordering and upsert session identity idempotently. Heartbeat absence means contact was lost, not definite crash. No OS-level metrics or remote control.

## Reliability

An in-memory batch remains protected against ordinary eviction while being spooled or transmitted. Queue pressure preferentially evicts oldest lowest-priority eligible events; if no eligible victims can make room, the new event is dropped and counted. Queue caps count serialized event bytes, not measured V8 heap. At most one data batch and one control request run concurrently; no background intervals or sockets are intentionally kept referenced. Explicit flush/shutdown are bounded best-effort calls. If a host crashes, in-memory logs and even asynchronous disk writes can be lost. Disk recovery replays stable IDs; the server must deduplicate. For security use private local storage, TLS, scoped keys, authorized organization-level policies on eventual backend, and minimize sensitive data at the source.

## Verification

The SDK contains local HTTP mock ingestion tests, actual built ESM/CJS child-process tests, redaction, ACK, retry, suspension, byte/event caps, disk replay, preload, process-crash behavior and exit-liveness checks. The tests never use real production credentials or customer logs. The test-only demo uses loopback; it is not a production ingestion service.

This phase adds no runtime dependency to the public Node SDK. Zod contracts live in the shared workspace package; the SDK produces the wire shape natively. The runtime validates options and exact ACKs independently.
