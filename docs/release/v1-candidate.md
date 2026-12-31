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
5. Confirm npm namespace ownership and approve official version/release. Prior to Phase 10 all packages remained private; the approved SDK candidates now use public metadata with a manual staged release. Build and inspect tarballs locally with `pnpm --filter @logdrishti/node pack` (likewise adapters). Do not publish until approved. Set release versions and public access only for approved SDK packages, not internal API/dashboard/worker packages. Verify ESM/CommonJS and types from packed artifacts, review license/dependency/security scan, tag changelog and publish using authorized credentials, then install-test from npm.

## Status

Repository implementation and automated tests are not equivalent to actual production or live traffic verification. Real B2B staging access, authorized workload hosting, live GitHub OAuth, and real load measurement remain operator/release gates. The hosted synthetic pilot and public early-access SDK releases are separately verified; neither establishes production readiness.

The release preflight script builds and packs the three SDK packages without publishing them: `bash scripts/release-preflight.sh`. Verification links use URL fragments so tokens are not sent to reverse-proxy access logs.

### Phase 07 local pilot result

The first expanded acceptance pilot passed in
[GitHub Actions run 52780835534](https://github.com/mohit31kumar/logdrishti/actions/runs/52780835534).
It used disposable native PostgreSQL and Redis services, real Chromium and an
actual Node child process and BullMQ worker. The 100-event synthetic burst
persisted in 131 ms on that CI runner; this is a smoke measurement, not a
production throughput claim. See [local pilot instructions](local-pilot.md).
Live SMTP, live GitHub OAuth, real B2B traffic and external staging are still
unverified. No hosting resources or public registry releases were created.

The enhanced release preflight extracts the private packed SDKs into a
temporary consumer's node_modules directory and checks package metadata,
license, exports, dependency version alignment and ESM/CommonJS runtime imports
and TypeScript compilation. At that time no registry install, credentials, private-flag
changes, version bump or publication are necessary for these checks.

### Dependency hardening before release

During the pilot the registry audit found high-severity Nodemailer and
critical development-only Tinypool advisories, plus moderate transitive and
low-severity build tooling advisories. The candidate updates Nodemailer to
11.4.1, BullMQ to a patched 6.9.3 (no minimum-release-age exception), Vitest to
4.1.12, and uses scoped patched semver, UUID and esbuild dependency overrides.
The repeat registry audit reported zero vulnerabilities across the resolved
runtime and development graph at the time of the check. This is a snapshot,
not a guarantee of future security; CI now runs the high/critical audit gate.
The new BullMQ major version must be validated with existing queues before
any deployment that would reuse a persistent Redis database; the pilot uses
a separate disposable Redis service.

## Phase 10 release

Follow [the npm release runbook and verified release evidence](npm.md). The hosted synthetic pilot is verified. The approved public early-access SDKs (Node 0.2.1, Express 0.1.1, Socket.IO 0.1.1) were staged using OIDC only and approved using maintainer 2FA; fresh npm installation, checksums, registry signatures and provenance attestations passed. The obsolete GitHub release secret was removed and original npm granular staging token revocation is maintainer-confirmed; the [post-removal OIDC check](https://github.com/mohit31kumar/logdrishti/actions/runs/53013501130) passed without staging. Phase 10.1 credential cleanup is complete. The [proposed Phase 11 non-production pilot plan](b2b-pilot.md) records the remaining hosting, access, data-scope and rollout decisions. Production readiness remains a separate decision.
