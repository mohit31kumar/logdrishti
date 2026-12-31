# Phase 11 — proposed non-production application pilot

**Status:** paused by maintainer for documentation work. Planning only; acceptance and implementation require operator approval. Phase 10.1 public early-access SDK release and credential cleanup are complete ([release evidence](npm.md)). This phase does not authorize production monitoring, a new npm release, paid services, or changes to the existing hosted synthetic pilot.

## Scope and approvals

The goal is to validate live logs, failures, process health and optional lifecycle integrations on a real Node.js B2B application in an isolated non-production environment. Use synthetic/test fixtures only initially; do not copy production databases or transmit customer, employee, payment, session, authentication or other confidential records. Obtain the application owner's/team lead's approval for instrumentation, hosting, access, logging scope and retention before connecting any workplace application.

The [free hosted demo](../deployment/cloud-pilot.md) is strictly personal, non-commercial and synthetic. Do not send workplace application logs there, even from staging. Vercel Hobby terms restrict use to personal, non-commercial purposes; Render Free can sleep and free Key Value has no persistence; Neon Free has storage/egress ceilings. See [Vercel terms](https://vercel.com/legal/terms), [Render free](https://render.com/docs/free), [Neon plans](https://neon.com/docs/introduction/plans). Do not purchase services or enable paid usage.

Deployment choices (pending):
- A: Existing authorized staging VPS or isolated company-managed VM, using native PostgreSQL, Redis, API, worker, dashboard and PM2/Nginx with HTTPS. Separate LogDrishti database, secrets, access control and process identity. Confirm available capacity and owner approval; no new paid provider required if capacity already exists.
- B: An isolated local copy of the application with synthetic data and a local native LogDrishti installation on loopback. Recommended first integration rehearsal; expand to A only with owner approval.
- Other hosting: separately verify business-use terms, data handling, resource limits and authorization. No paid services without explicit approval.

No monitored-application repository, branch, runtime, startup path, service topology or actual workload has been verified for this phase. Request read access to the non-production source or sanitized manifests and entry/startup configuration. No private repository names, network details or employer identifiers belong in this public plan.

## Pilot sequence

| Stage | Work and exit gate |
| --- | --- |
| 11.1 — inspect and local rehearsal | Identify actual Node version, module system, package manager, startup path, PM2/systemd process model, existing logger/security controls and Express/Socket.IO versions if present. Node SDK requires Node 22+. Build a disposable native LogDrishti instance and switch on capture only for synthetic fixtures. Use published pinned versions; prove original terminal output, SDK-to-dashboard delivery, no credentials in captured logs, and rollback. Do not upgrade the application's runtime without approval. |
| 11.2 — authorized staging integration | Add one explicit, server-only startup integration on a non-production branch and one service replica. Disabled by default; initialize only when explicitly enabled in the chosen non-production environment with a scoped write-only key. Do not modify production deployment settings. Keep keys in runtime secrets, not source, browser or CI output. Use existing graceful shutdown workflow. Enable optional Express and Socket.IO adapters only after inspection and approval. |
| 11.3 — resilience and security | Exercise ingestion outage/recovery, bounded queue/drop behavior, graceful shutdown and isolated crash, scoped key and access denial, redaction canaries, heartbeat loss/reconnect, retention, dashboard reload and filters. Exercise request and Socket.IO lifecycles using synthetic requests where enabled. Measure overhead and compare with disabled baseline. No intentional faults on live/shared or production services. |
| 11.4 — limited observation | Proposed 24–72 hour observation with synthetic staging traffic, approved users and agreed resource ceilings. Record timings, dropped events, queue depth, CPU/RSS, API timings, dashboard behavior and problems. Roll back on unexpected disclosure, instability or resource pressure. |
| 11.5 — acceptance | Publish a sanitized acceptance summary without private logs or secrets. Fix defects on appropriate branches and repeat tests. Obtain operator sign-off before expanding scope; production rollout remains separate. |

## Integration contract and conservative defaults

Install only the packages that are needed, at exact verified versions: `@logdrishti/node@0.2.1`, optional `@logdrishti/express@0.1.1`, optional `@logdrishti/socket.io@0.1.1`. Use the existing application package manager and lockfile. See the [Node SDK](../../packages/sdk-node/README.md), [Express adapter](../../packages/sdk-express/README.md), and [Socket.IO adapter](../../packages/sdk-socketio/README.md).

- Explicit initialization before application logging, with a non-production allowlist and `LOGDRISHTI_ENABLED=true` opt-in check implemented by the application. Ordinary import does not capture anything; the existing preload switch does not automatically gate explicit initialize calls. Use the API base origin, HTTPS except on loopback, and a unique project/environment/service ingestion key. Preserve certificate verification and fail-open behavior.
- Start synthetic rehearsal at info level with console, stdout, stderr, process errors and warnings enabled, using fake values only. For authorized staging, start with warn/error console and process capture, raw streams disabled until logging audit permits them. Info-level healthy lifecycle records may be filtered, so briefly enable info for controlled synthetic adapter exercises only. Avoid log storms; do not collect request bodies, query values, raw URLs, headers, cookies, socket payloads, room names, identifiers, tokens, credentials or environment dumps.
- Preserve original local terminal output. Keep default redaction enabled and configure organization-enforced redaction and additional reviewed field/literal rules. Redaction is defense in depth, not permission to log private data; unstructured/split writes and unconventional formatting may evade it. Restrict organization membership and review sample output before widening capture.
- Memory buffer only initially (default 5 MiB serialized / 5,000 events), batching and backoff defaults, no persistent spool. Queue cap may drop events; measure and report losses. Fatal errors are best-effort and immediate process termination may lose undelivered events. No change to application crash semantics. Reevaluate disk buffer only with explicit privacy/storage approval.
- Default pilot proposal: three-day retention, invitation-only workspace if supported by the installation's configuration, one service and scoped key, conservative ingestion quotas with owner-approved capacity. Expand replicas only after baseline tests. Native PostgreSQL and Redis are private; expose only authorized HTTPS dashboard/API access. No Docker.
- Add Express middleware after initialization and before routes if supported; it observes method, route template, response status and duration. Attach Socket.IO adapter to the existing server instance only if applicable; connection/disconnect lifecycle only, no payloads/IDs/handshake. This is not a WebSocket transport diagnostic by itself. Detach during existing shutdown and await bounded SDK shutdown after stopping new work.

## Proposed measurable acceptance criteria

These are targets to confirm at readiness review, not production SLAs or measured results.

- Fresh npm install succeeds on supported runtime and module system, startup in disabled state remains unchanged, and enabled startup emits a synthetic canary without changing terminal output.
- All scripted healthy-path synthetic test events arrive exactly once in the dashboard for the expected service/environment; record latency (proposed p95 <= 5 seconds on an awake healthy local/staging deployment, excluding outages).
- Synthetic secrets in the agreed redaction test corpus never appear in remote logs. Unauthorized/mismatched ingestion scope and cross-project reads are denied. No business data is transmitted.
- During a controlled ingestion outage, application requests continue normally, queue growth remains bounded, recovery flushes eligible buffered events and losses are explicitly accounted for. Test bounded shutdown and crash recovery only in isolated processes; no requirement for guaranteed fatal-event delivery.
- Verify heartbeat/status, filtering, reconnect, retention cleanup and optional adapter lifecycle events. Record actual cleanup lag relative to configured retention rather than assuming immediate deletion.
- Measure CPU, RSS and request p95 against an identical SDK-disabled baseline at agreed synthetic traffic levels; suggested initial request p95 overhead ceiling 5% or 5 ms (whichever is greater), with CPU/RSS limits agreed for the host. Treat any regressions, unbounded growth or unexpected drops as failure requiring diagnosis.
- Rollback: disable integration using the feature flag and restart only the staging application if necessary; verify the original terminal and application remain healthy, revoke pilot ingestion key, purge pilot test logs under approved retention/removal procedure. No production services are touched.

## Decisions needed before implementation

1. Confirm the non-production repository/branch and read access (or supply sanitized manifests/startup files). Do not send credentials.
2. Choose A (authorized staging host) or B (local rehearsal first, then staging); confirm permission and isolation. Confirm whether an approved staging host exists.
3. Confirm synthetic/test-data-only scope and responsible owner/team lead approval before workplace instrumentation or transfer.
4. Approve Node SDK first, optional Express/Socket.IO only when applicable, conservative default capture, memory-only buffering, 3-day retention, limited observation and rollback criteria; adjust if needed.

Only after these decisions and inspection may the implementation branch and actual integration changes be prepared.
