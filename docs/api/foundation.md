# API foundation

- GET /api/v1/health/live — 200 when API responds.
- GET /api/v1/health/ready — 200 if PostgreSQL and Redis respond, otherwise 503. Readiness checks have a two-second response deadline; DB pool and connection settings bound underlying acquisition separately.
- All other endpoints return 404. Phase 01 does not accept logs.

Planned authenticated ingestion: POST /api/v1/ingest/logs, heartbeat and session lifecycle. History and live stream: project-scoped REST and SSE. Do not expose until authorization and security gates are implemented.
