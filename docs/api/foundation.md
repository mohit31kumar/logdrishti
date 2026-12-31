# API foundation

**Historical Phase 01/02 record.** This is not the current API surface. See the [current platform and API reference](../guides/platform.md) and [V1 candidate contract](../release/v1-candidate.md#api-contract).

- GET /api/v1/health/live — 200 when API responds.
- GET /api/v1/health/ready — 200 if PostgreSQL and Redis respond, otherwise 503. Readiness checks have a two-second response deadline; DB pool and connection settings bound underlying acquisition separately.
- All other endpoints return 404. Phase 02 still does not accept logs. The SDK wire contracts are defined in [Phase 02](../sdk/phase-02.md).

Planned authenticated ingestion: POST /api/v1/ingest/logs, heartbeat and session lifecycle. History and live stream: project-scoped REST and SSE. Do not expose until authorization and security gates are implemented.
