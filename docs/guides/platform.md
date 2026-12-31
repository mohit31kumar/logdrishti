# Platform and API reference

The current early-access candidate implements multi-organization and multi-project access, scoped ingestion keys, REST and SSE log history, sessions, configurable retention and a background worker. See the [V1 candidate contract](../release/v1-candidate.md#api-contract) for the complete route groups and access rules.

## Data flow

1. The application initializes the Node SDK; it intercepts selected Node logging sources while preserving their original behavior.
2. The SDK normalizes, filters and redacts messages, buffers bounded events, and sends batches to the API through outbound HTTPS.
3. The API validates the scoped bearer key, tenant, event schema and quotas; it enforces storage-side redaction and acknowledges after committing to PostgreSQL (or validating a duplicate).
4. Redis coordinates live notifications and rate limits. Dashboard clients replay committed log cursors after reconnecting.
5. The worker expires log records according to project retention. Some receipt/session metadata is retained separately for deduplication and monitoring.

## Core API endpoints

| Method | Path | Access |
| --- | --- | --- |
| GET | `/api/v1/health/live` | Liveness |
| GET | `/api/v1/health/ready` | Readiness |
| POST | `/api/v1/ingest/logs` | Scoped bearer ingestion key |
| POST | `/api/v1/ingest/session/start` | Scoped bearer ingestion key |
| POST | `/api/v1/ingest/heartbeat` | Scoped bearer ingestion key |
| POST | `/api/v1/ingest/session/end` | Scoped bearer ingestion key |
| GET | `/api/v1/projects/:project/logs` | Authorized dashboard session |
| GET | `/api/v1/projects/:project/stream` | Authorized dashboard session (SSE) |
| GET | `/api/v1/projects/:project/sessions` | Authorized dashboard session |

Readiness reports the availability of PostgreSQL and Redis. A successful readiness response does not prove a particular key has access or an event has been stored. SDKs handle batching and exact acknowledgement validation; use the [wire contract](../sdk/phase-02.md) for protocol details (the phase document retains its original historical boundary).

Log query fields include `before`, `after`, `limit` (max 200), `q`, `level`, `service`, `environment`, `from`, `to`. Cursors are strings, not JavaScript numeric IDs. The dashboard handles reconnect and history pagination.

## Access and retention

A scoped key can write for its assigned project, service and environment; it does not grant dashboard access. Key material is displayed only on creation or rotation. Dashboard sessions are separately authenticated; project membership and role checks protect reads and exports.

Log retention defaults to seven days and can be configured from one to 90 days per project. Expired records are excluded from history and cleaned by the worker in bounded batches; physical deletion can lag. Deduplication receipts and session metrics may persist for up to 90 days.

## Security checklist

- Use only an authorized non-production host, HTTPS, private PostgreSQL/Redis, and least-privilege service users. Do not bypass certificate checks.
- Minimize captured information and never log request bodies, passwords, credentials, authorization headers, payment information, secrets or environment dumps.
- Keep SDK redaction enabled and configure matching organization/project storage rules. Organization rules do not protect data before upload; redaction cannot guarantee removal of arbitrary sensitive strings.
- Enable an explicit non-production opt-in switch in the monitored app. Scope keys narrowly, rotate/revoke when no longer needed, and restrict workspace membership.
- Start with memory-only buffering and set quotas. Disk spools are opt-in, require protected storage, and may retain information after exit.
- Keep the monitored service's existing logging and graceful shutdown. Immediate crashes can lose events; heartbeat loss indicates loss of contact, not proof of a crash.
- Do not expose a remote terminal or allow remote command execution. Do not connect workplace or production data to the personal hosted demo.

Review the [deployment gates](../release/v1-candidate.md#deployment-and-pilot-gates) before widening use. Real staging and production acceptance are still pending.
