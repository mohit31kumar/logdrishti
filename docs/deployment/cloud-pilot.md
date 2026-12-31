# Phase 09 — free cloud pilot (preflight)

This is a **non-production, synthetic-data** pilot, not a production deployment.
The native VPS setup remains supported. No Docker, paid plans, SDK publication,
or production B2B credentials are authorized by this phase.

## Approved providers and limits

- Render free native Node web service, Singapore region, for the API.
- Render free Key Value, same workspace and region, with `noeviction`, no
  external IP allowlist and no disk persistence. Redis may lose its entire
  state on restarts. PostgreSQL remains the source of truth for acknowledged
  events; worker scheduling and SSE replay must be tested after a cache reset.
- Neon Free PostgreSQL; select a nearby available region. Use a dedicated
  pilot database, not another application's database.
- Vercel Hobby dashboard for a personal/non-commercial open-source demo only.
  Review the hosting plan before any workplace/commercial use.
- Default provider domains and automatic deployment **after a successful CI
  run**, not on an unverified commit.

Render free web services can sleep; neither SSE nor maintenance is guaranteed
while sleeping. An independent Render worker is not a free compute option.
Render also blocks SMTP ports 25, 465, and 587 on free web services. The
existing Gmail SMTP transport cannot work there, and replacing it with an HTTP
mail transport or co-locating the worker requires approval before provisioning
the remaining services.

Provider references: [Render free](https://render.com/docs/free),
[compute plans](https://render.com/docs/compute-plans),
[outbound connections](https://render.com/docs/outbound-connections),
[Neon plans](https://neon.com/docs/introduction/plans),
[Neon connection pooling](https://neon.com/docs/connect/connection-pooling),
[Vercel terms](https://vercel.com/legal/terms).

## Neon credentials and verified TLS (implemented)

Create a dedicated Free project and database in [Neon Console](https://console.neon.tech/).
On **Connect**, copy the pooled connection URL for API and worker, and the
direct (pooling off) URL for Umzug. Configure in the host's environment,
never Git or dashboard build variables:

| Name                   | Value                                 |
| ---------------------- | ------------------------------------- |
| DATABASE_URL           | Neon pooled PostgreSQL connection URL |
| DATABASE_MIGRATION_URL | Neon direct PostgreSQL connection URL |
| DATABASE_SSL           | true                                  |
| DATABASE_POOL_MAX      | 3 (initial pilot recommendation)      |

The migration CLI uses DATABASE_MIGRATION_URL if present and otherwise uses
DATABASE_URL as before. When DATABASE_SSL=true, the client enforces
`sslmode=verify-full` and rejects invalid server certificates even if the
connection URL specifies weaker options. Do not disable certificate validation
or set NODE_TLS_REJECT_UNAUTHORIZED=0.

Use only same-region private Render Key Value connectivity; the host's
internal REDIS_URL is not a browser configuration. A free Redis instance must
not be made publicly reachable for the application's convenience.

## Native build and readiness

Repository root, Node 24.x and pnpm 11.25.0:

```sh
pnpm install --frozen-lockfile
pnpm --filter @logdrishti/server... --filter @logdrishti/worker... build
# Run migrations in a controlled release/start step (not during a public
# frontend build). Use the direct Neon connection.
pnpm db:migrate
pnpm db:status
```

Web service binds HOST=0.0.0.0 and the provider-assigned PORT. NODE_ENV=production,
a strong JWT_SIGNING_KEY (at least 32 bytes), actual APP_ORIGIN (HTTPS, without
trailing slash), private REDIS_URL, the above database settings, and working
mail configuration are required. Production startup currently requires SMTP;
do not use fabricated credentials or plaintext tokens as a workaround.

Health endpoints: GET /api/v1/health/live and GET /api/v1/health/ready.
Readiness checks PostgreSQL and Redis; verify migrated schema and working
mail separately. Initial sizing and request/retention limits must be verified
against the small development quotas. Do not send production logs.

## Vercel dashboard and CI gate

Dashboard builds from the pnpm workspace with Node 24.x:
`pnpm --filter @logdrishti/dashboard... build`, output
`apps/dashboard/dist` when building from repository root. Configure framework
Vite and the actual API origin after Render assigns it.

The current dashboard uses relative /api URLs and same-site secure HttpOnly
cookies. Keep the browser API same-origin via a tested Vercel external rewrite
to the actual HTTPS Render origin; put the API rewrite before the SPA fallback.
Do not loosen cookies or CORS to accommodate unrelated default domains. Test
Set-Cookie, CSRF origin checks, OAuth callbacks, SSE latency, disconnect/replay
and proxy timeout behavior on the actual hosted domains. The SDK can send
directly to Render's HTTPS endpoint. Do not expose secret values to Vite.

Render: use the connected GitHub repository and "After CI Checks Pass";
a bare public-repository URL does not provide this automatic Git integration.
Vercel: only promote the tested commit after GitHub Actions succeeds; use
provider deployment checks if available on the selected plan, otherwise a
CI-controlled deployment with secrets stored in a protected GitHub environment.
Verify the gate before enabling automatic public deployment.

## Remaining operator decisions and hosted checks

- Approve free-pilot maintenance strategy (co-located worker may sleep with
  the API; the separate worker remains supported for paid/native deployments).
- Approve compatible mail delivery over HTTPS (Gmail API with OAuth or another
  authorized transactional email API); retain SMTP for native deployment.
- Confirm personal/non-commercial scope of the Hobby pilot.
- Create Neon Free project, configure secret variables directly in Render;
  do not send database passwords or OAuth refresh tokens in chat/commits.
- Configure identity-only GitHub OAuth app callback using the actual dashboard
  origin + /api/v1/auth/github/callback when both domains are known.
- Deploy and verify signup/verification, auth, organization/project/key
  creation, synthetic SDK ingestion, live SSE, revocation, retention, sleep
  and restart recovery. Validate usage/billing and GitHub CI gating.
- Do not publish npm packages until hosted verification has passed and package
  publication is explicitly authorized.
