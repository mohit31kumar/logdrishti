# Phase 09 — free cloud pilot

This is a **personal, non-commercial, synthetic-data** pilot. Unlike production
hosting, the free API can sleep; do not use it to monitor the real workplace B2B
application. Native VPS deployment, independent workers and SMTP remain supported.
No Docker, paid plans, SDK publication or production credentials are authorized.

## Provider inventory and constraints

- Render: existing free `logdrishti-redis` Key Value in Singapore, private access,
  noeviction, no disk persistence. Do not provision a second Redis or open public
  access. Free Key Value restarts can discard all state.
- Render: one free native Node web service for the API **and** maintenance worker,
  in Singapore. A separate worker is not a free service. Startup runs Umzug
  migrations before starting both children. An unexpected child exit stops both;
  the worker re-creates its scheduler if free Redis loses it.
- Neon Free: dedicated PostgreSQL pilot database, nearby available region.
- Vercel Hobby: single static dashboard, default domain, personal/demo use only.
- Gmail API with OAuth over HTTPS: Render free services block SMTP ports 25, 465
  and 587. Native installations retain SMTP as the default.
- GitHub Actions: Render after CI checks pass; dashboard REST deployment only
  following the full CI verification job.

A sleeping service cannot guarantee live logs or timely maintenance. Redis rate
limits, revocation/event coordination and job state can be lost on restart; the
database is the source of truth for durable log acknowledgements. Test recovery
before considering any wider use. Lower quotas and an optional 20-send limit per
24-hour Redis window reduce demo abuse but are not hard provider billing limits.
Do not enable paid features or add payment instruments.

Provider references: [Render free](https://render.com/docs/free),
[compute plans](https://render.com/docs/compute-plans),
[outbound connections](https://render.com/docs/outbound-connections),
[Neon plans](https://neon.com/docs/introduction/plans),
[Neon connection pooling](https://neon.com/docs/connect/connection-pooling),
[Vercel terms](https://vercel.com/legal/terms).

## Operator setup — secrets stay in provider dashboards

1. Create a dedicated Free project in [Neon Console](https://console.neon.tech/).
   In **Connect**, copy the pooled connection URL and direct (pooling off) URL.
2. Create an empty Vercel project in the personal Hobby workspace, named
   `logdrishti-dashboard`, with the root at the repository root, Node 24.x, and
   no Git-triggered deployment. Record the exact assigned HTTPS dashboard domain
   and project/organization IDs. Do not enable automatic Git deployments.
3. Create a personal dedicated Gmail sender. In [Google Cloud Console](https://console.cloud.google.com/),
   enable Gmail API, configure OAuth consent and credentials, and authorize only
   `https://www.googleapis.com/auth/gmail.send` with offline access. Use the
   mailbox owner's own consent flow. An external OAuth app in Testing status
   normally has refresh tokens that expire in seven days; reauthorize or choose
   an appropriate consent configuration before relying on longer delivery.
   See [Google OAuth](https://developers.google.com/identity/protocols/oauth2)
   and [Gmail send](https://developers.google.com/workspace/gmail/api/guides/sending).
4. Connect GitHub to Render under account settings if necessary. Review the
   `render.yaml` Blueprint for one free web service, using the existing Key Value
   internal URL, and supply the required variables directly in Render:

| Variable               | Value                                           |
| ---------------------- | ----------------------------------------------- |
| DATABASE_URL           | Neon pooled URL                                 |
| DATABASE_MIGRATION_URL | Neon direct URL                                 |
| REDIS_URL              | Existing private Render Key Value internal URL  |
| APP_ORIGIN             | Exact dashboard HTTPS origin, no trailing slash |
| GMAIL_FROM             | Authorized Gmail sender address                 |
| GMAIL_CLIENT_ID        | Google OAuth client ID                          |
| GMAIL_CLIENT_SECRET    | Google OAuth client secret                      |
| GMAIL_REFRESH_TOKEN    | Google offline refresh token                    |

The Blueprint generates JWT_SIGNING_KEY and fixes strict TLS, free plan and pilot
quotas. Keep all secret values out of Git, Vite env, logs, and chat.
DATABASE_SSL=true enforces certificate validation (verify-full); do not weaken it.
GitHub OAuth is optional at initial startup: register an identity-only GitHub
OAuth app with callback APP_ORIGIN + /api/v1/auth/github/callback, then set
GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Render together.

## CI-gated dashboard deployments

The repo's `vercel.json` disables Git-triggered Vercel deployments. Connect
the project to Actions via the `cloud-pilot` GitHub environment. Restrict
deployment to main; protect main from unreviewed pushes. Set environment secret
VERCEL_TOKEN with least Vercel account access (project-scoped where supported).
Never paste the token in chat or commit it. Add environment variables:

- VERCEL_ORG_ID and VERCEL_PROJECT_ID (actual project IDs).
- RENDER_API_ORIGIN (actual HTTPS *.onrender.com origin, no trailing slash).

Set repository Actions variable CLOUD_DEPLOY_ENABLED=true only after the
backend is ready and variables are configured. Run the CI workflow on main
with workflow_dispatch for the first dashboard release; subsequent main pushes
trigger automatic deployment only if verify succeeds. The deploy job builds the
verified commit with the frozen lockfile and uploads only the static dashboard
assets and generated routing config via the Vercel REST API. The token is
exposed only to the REST step, not install/build or PR jobs. The script polls
for a READY production deployment; failed/timeout deployments fail the job.
No Vercel CLI or version variable is required. The deployment uses the Other
(static) preset with no remote install/build command; the static files are
served from public/. Protect main with required pull requests and the verify
CI check (no reviewer count required for this single-owner pilot).
No backend credentials belong in Vercel or GitHub's environment.

The workflow generates the same-origin /api rewrite from the real Render
origin, then a SPA fallback. Browser auth uses secure HttpOnly cookies and
CSRF checks against APP_ORIGIN. The SDK targets Render directly. Verify actual
hosted forwarding including Set-Cookie, OAuth callback, SSE buffering/timeouts
and reconnect replay. Do not loosen cookies or CORS.

## Verification checklist

- CI lint/build/typecheck/unit/integration/E2E/local pilot/cloud supervisor/pack.
- Render readiness GET /api/v1/health/ready, liveness GET /api/v1/health/live;
  verify logs for both children, migrations and Neon/Redis connectivity.
- Dashboard deep links, signup and email verification, account login, CSRF,
  organization/project/key creation, mock SDK ingestion and live SSE.
- Key revocation, retention, Redis restart recovery and cold start.
- Confirm remaining free quota, no billable add-ons, and gated deployments.
- Only release npm packages after successful hosted verification and explicit
  npm publication approval.
