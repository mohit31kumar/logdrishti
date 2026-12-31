# Approved architecture — Phase 01

**Historical architecture decision record.** For current capabilities and release status, see the [platform reference](../guides/platform.md) and [V1 candidate](../release/v1-candidate.md).

## Product

LogDrishti is a hybrid open-source, self-hostable logging platform with a future optional managed cloud service. Public development repository `mohit31kumar/logdrishti`, MIT license. The initial production pilot, official V1 release, npm publishing, and production deployment require separate approval.

## Decisions

- pnpm + Turborepo, TypeScript, React + Vite + Tailwind CSS + Lucide, feature-based organization.
- Express API, PostgreSQL, Sequelize Model.init(), Umzug, Redis from V1, separate BullMQ worker, stateless multi-instance API, PM2/Nginx native VPS and compatible cloud platforms. No Docker.
- Zod runtime schemas, Argon2id, TanStack Query, Vitest, Supertest, Playwright. node-redis, Nodemailer, jose, Helmet, React Router, TanStack Virtual, React Hook Form, Pino, BullMQ.
- SDK for JavaScript/TypeScript, ESM and CommonJS. Console/stdout/stderr/process capture, preserve original terminal output; avoid duplicates and observe fatal errors without changing crash semantics. Optional Express and Socket.IO adapters; optional bounded disk spool, bounded memory queue.
- Outbound HTTPS batched ingestion, scoped hashed write-only API keys (project/environment/service). No incoming ports on monitored applications. Never execute remote commands or expose terminals.
- PostgreSQL durable event store; ACK only after durable commit or verified duplicate. Redis Pub/Sub is a notification/hint, not durable transport. SSE from API instances with database-backed replay and event deduplication. Implement an ordering-safe cursor and overlap/gap recovery, with reconciliation after missed publication; do not use an allocated sequence alone as proof of commit order.
- Multi-organization and multi-project, default personal workspace plus extra organizations. Owner/admin/developer/viewer with project-level permissions. Platform administrators do not automatically read tenant logs. Public registration by default, configurable invitation-only and disabled modes, email verification/quotas/rate limits.
- GitHub OAuth authorization code flow + state + PKCE, identity-only scopes; email/password with verification, secure account linking and password recovery. HttpOnly/Secure session cookies and rotation/revocation, Redis ephemeral OAuth state.
- Redaction defaults enabled and entirely configurable by authorized admins, with enforceable organization-level policies. SDK redaction before spool and transport, server redaction before persistence. Never promise complete secret detection. Disabling SDK redaction may still leave an enforced server policy. No automatic HTTP body, auth header or environment dumps.
- Retention default seven days, configurable 1–90. Project quotas, bounded cleanup and export controls. Initial indexed PostgreSQL table; evaluate partition strategy by benchmark.
- Session start/end, heartbeats and process metrics. Heartbeat absence reflects lost communication, not definite crash. External supervisor needed for OS/VPS failures.
- Compact developer dashboard, light/dark modes. SSE event buffer and virtualized log viewer future; TanStack Query for REST data.

## Multi-instance topology

SDK -> HTTPS Nginx -> API instances -> PostgreSQL; persisted events -> Redis notifications -> any API instance -> SSE dashboard. Worker coordinates durable background tasks (BullMQ) and shared database, with idempotent jobs. API instances have independent capped pools. API authentication/tenant enforcement is required before any real data endpoint. Redis outage must never lose acknowledged logs; replay and reconciliation recover persisted events. Migrations execute once per deployment before app rollout.

## SDK planned defaults (provisional until benchmarks)

100 events / 1 second batches, 256 KB requests, 32 KB event cap, up to 5 MB or 5,000 events in memory, 5 s timeout, exponential backoff+jitter capped at 60 s, 30 s heartbeat, optional 50 MB disk spool. INFO minimum. Preserve original console output. No unbounded queues, blocking network I/O, or forced exit overrides.

## Roadmap

1. Foundation/architecture (this repository).
2. Core SDK capture, normalization, redaction, bounded queues, retries, process lifecycle.
3. Auth, tenants, projects, credentials, database migrations and permissions.
4. Durable ingestion, log queries, deduplication, retention, replay.
5. Dashboard live console, explorer, SSE and exports.
6. Monitoring, worker jobs, invitations, auditing and adapters.
7. Approved staging pilot and verified production deployment.
8. Public V1 release after explicit authorization.
9. Optional external agent, alerting and SaaS.

Phase 01 leaves business schemas and authenticating endpoints for Phase 03, and capture/transport for Phase 02. Version choices: Node 24 and pnpm 11.25.0; packages pinned via lockfile. API health endpoints are internal operational diagnostics, not an access-controlled product API.
