# LogDrishti V1 candidate

## Run locally or on native staging

Use the README bootstrap sequence. Set a stable random JWT_SIGNING_KEY (at least 32 bytes) on all replicas, APP_ORIGIN to the exact browser origin, and configure SMTP credentials and sender. For GitHub OAuth configure an OAuth application with callback `APP_ORIGIN/api/v1/auth/github/callback`; identity scopes only. GitHub is optional until configured. No provider credentials are committed. Register and verify, create a project, create a scoped ingestion key, then initialize the SDK with the exact service/environment. Keep the key in the monitored application's environment. No inbound connection to the monitored VPS is required.

## API contract

- Auth: `/api/v1/auth/{config,register,verify,resend,login,refresh,logout,me,password/forgot,password/reset,github/start,github/callback}`. Cookie sessions; modifying browser requests require the configured same-origin Origin header. GitHub login and separately authorized linking use state, browser binding, and PKCE.
- Organizations: `/api/v1/organizations`, `/:org/projects`, `/:org/members`, `/:org/invitations`, `/:org/audit`, `/:org/redaction`, `/:org/transfer`, and owner-only deletion. Personal workspace cannot be transferred or deleted. Invitations are accepted only by the verified invited address.
- Projects: `/api/v1/projects/:project`, `/members/:member`, `/keys`, `/keys/:key/rotate`, `/logs`, `/logs/export`, `/stream`, `/sessions`. Key material returned only on creation/rotation. Viewer cannot export or administer; project membership is checked on all data reads. Exports are JSON, capped at 200 matching events per request, with cursor pagination.
- SDK: Bearer API key on `/api/v1/ingest/logs` and `/session/start`, `/heartbeat`, `/session/end` under `/api/v1/ingest`. HTTP 200 ACK after commit. Duplicate IDs and identical payload digest are recognized up to 90 days; conflicting duplicates are rejected. Daily per-project quota default 100,000 accepted new events, adjustable via project settings API. Redis limits fail closed.
- Log queries accept `before`, `after`, `limit` (up to 200), `q`, `level`, `service`, `environment`, `from`, `to`. Bigint cursor sent as string. SSE accepts `after` or Last-Event-ID; ordered project write lock makes allocated cursors commit-safe, polling reconciles lost Redis notifications. Streams periodically recheck membership and session revocation. The browser keeps a bounded newest-first buffer and can load older results.
- Server redaction combines configured project and enforced organization rules, supports default sensitive fields, additional fields/paths and literal replacements. Routing identifiers must not contain secrets. No redaction system can guarantee discovery of every secret. SDK rules must be configured independently to protect the pre-upload buffer; organization rules protect storage. No arbitrary regex execution.
- Logs expire from history by project retention (default 7 days, 1–90); scheduled BullMQ cleanup removes expired rows in bounded batches. Deduplication metadata holds IDs/hashes for 90 days and session metrics for up to 90 days. No raw message content in receipts. Offline process status is loss of contact, not proof of crash.

## Deployment and pilot gates

1. Obtain a staging host or approved cloud account, domain, TLS certificates, PostgreSQL/Redis configuration, SMTP and GitHub OAuth application settings; keep all secrets outside Git. No Docker.
2. Run native setup, migrations once, PM2 and Nginx on an isolated staging system. Use minimum privileges, TLS, private DB/Redis, encrypted backups, same-origin static dashboard/API and secure cookies. Verify forwarded IP handling with proxy enabled only behind trusted local Nginx.
3. Verify registration, verification, password reset, OAuth/linking, invitation, cross-org and revocation tests; test SDK on a non-production copy of the B2B application including network disconnect/recovery, crashes, multiple replicas, redaction and retention. Exercise SSE reconnect across replicas and measure event latency, throughput, resource use, and cleanup lag at realistic load; tune quotas/pools based on measured data.
4. Approve staging-to-production rollout separately. No remote shell/control feature is included. Stop SDK with its shutdown/disable option if application overhead or disclosure risk arises.
5. Confirm npm namespace ownership and approve official version/release. All packages remain private; build and inspect tarballs locally with `pnpm --filter @logdrishti/node pack` (likewise adapters). Do not publish until approved. Set release versions and public access only for approved SDK packages, not internal API/dashboard/worker packages. Verify ESM/CommonJS and types from packed artifacts, review license/dependency/security scan, tag changelog and publish using authorized credentials, then install-test from npm.

## Status

Repository implementation and automated tests are not equivalent to actual production or live traffic verification. Hosting selection, staging access, SMTP/GitHub credentials, real load measurement, namespace availability and publication remain operator/release gates.

The release preflight script builds and packs the three private SDK packages without publishing them: `bash scripts/release-preflight.sh`. Verification links use URL fragments so tokens are not sent to reverse-proxy access logs.
