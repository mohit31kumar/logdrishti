# Docker-free native VPS foundation

**Isolated, authorized development/staging only. Production operation still requires separate readiness approval.** Example Ubuntu/Debian commands require the machine administrator. Install Node 24, pnpm 11.25.0, native PostgreSQL, Redis, Nginx and PM2 using trusted sources. Bind PostgreSQL and Redis privately and set strong credentials; use verified TLS for remote managed connections. Use a dedicated unprivileged application user. Ensure database backups and enough connections across API processes.

Create a new database and role for LogDrishti. Configure .env from the template (restrict file access to the application user), set HOST=127.0.0.1, DATABASE_URL and REDIS_URL. If using external database TLS, set DATABASE_SSL=true; use rediss:// for remote Redis TLS. Never allow insecure external database access.

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm db:migrate
pnpm db:status
pm2 start ecosystem.config.cjs
pm2 status
curl --fail http://127.0.0.1:4000/api/v1/health/ready
```

Run migrations only once, not in each PM2 instance. PM2 cluster mode accepts requests on one loopback port. SSE reconnects using PostgreSQL cursor replay; verify behavior on your actual host. The example Nginx config is an internal loopback HTTP staging template, with proxy buffering disabled for SSE. Set the static root to the real absolute dashboard build path and validate configuration before reloading. For internet-facing deployment later, configure real HTTPS certificates, firewall, authentication, quotas and hardened ingress; do not use this phase's template as a public deployment.

Use scripts/bootstrap.sh and scripts/update.sh from the checkout (update script does not pull or overwrite local changes). Install only acknowledged dependencies. Rollback must account for schema changes; do not automatically roll back database migrations. Separate worker and API processes can later deploy to different hosts.

Cloud target: persistent Node service for API and worker, managed Redis and PostgreSQL, static frontend. Prefer same-origin reverse proxy for cookies/SSE, configure trusted proxy deliberately, and verify SSE connection limits on actual providers. A separate personal synthetic cloud pilot has been verified; see [cloud pilot](cloud-pilot.md).

## Candidate configuration

Before starting PM2 in staging, populate `APP_ORIGIN=https://your-staging-host`, `JWT_SIGNING_KEY` (generate once, share across replicas), `SMTP_HOST`, `SMTP_FROM` and SMTP credentials. Set `TRUST_PROXY_LOOPBACK=true` only when Nginx is the sole ingress and the API binds loopback. Configure the optional GitHub OAuth callback at `APP_ORIGIN/api/v1/auth/github/callback`. A public registration mode is configurable and rate-limited; consider invitation-only for pilot. Do not copy production B2B secrets into test logs. For a cloud deployment use a persistent Node API and worker, managed Postgres/Redis, and same-origin dashboard proxy with streaming support. Actual credentials, capacity and network limits must be verified on the selected provider.

See [candidate launch gates](../release/v1-candidate.md). The synthetic pilot has been verified; real B2B staging and public production deployment remain unverified.
