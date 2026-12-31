# LogDrishti

See beyond your terminal. An independent, self-hostable application logging and monitoring platform, with a future managed cloud offering. This repository is public for development. Official V1 and npm releases require separate approval.

**Status: V1 implementation candidate — production pilot and release pending.** Includes the Node SDK, authenticated ingestion, multi-tenant accounts, live dashboard, scoped keys, session monitoring, and maintenance worker. No production deployments or npm publishing have been performed. Do not connect production applications until the staging/security/pilot gates have been passed.

## Requirements

- Node.js 24 LTS and pnpm 11.25.0 (pinned bootstrap version)
- PostgreSQL and Redis running natively or as managed services
- Git, Linux shell for deployment; PM2 and Nginx for native deployment
- No Docker or Docker Compose

```bash
cp .env.example .env
# Configure PostgreSQL, Redis, SMTP, APP_ORIGIN, JWT_SIGNING_KEY in .env; never commit it.
pnpm install --frozen-lockfile
pnpm build
pnpm db:migrate
pnpm db:status
pnpm dev
```

Dashboard: http://localhost:5173 · API: http://127.0.0.1:4000/api/v1/health/live. Vite proxies /api to the API. Use separate terminal processes if needed: `pnpm --filter @logdrishti/server dev`, `pnpm --filter @logdrishti/worker dev`, `pnpm --filter @logdrishti/dashboard dev`. Build shared packages before starting dev.

## Verification

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:integration  # requires a disposable native PostgreSQL database and Redis
pnpm exec playwright install chromium
pnpm test:e2e
```

Unit/API tests use Vitest and Supertest; integration tests require real services, and Playwright tests verify the dashboard with controlled API responses. GitHub Actions runs all checks without container services. See [SDK guide](packages/sdk-node/README.md), [Phase 02 wire protocol](docs/sdk/phase-02.md), [deployment](docs/deployment/native-vps.md), [architecture](docs/architecture/phase-01.md), [security](docs/security/baseline.md), [SDK](docs/sdk/foundation.md), and [API](docs/api/foundation.md).

## Scope and release

The SDK package names are provisional; ownership of the @logdrishti npm scope must be confirmed before release. All workspace packages are private as a publication safeguard. No automatic publishing or deployments. MIT license.

See [V1 candidate and launch checklist](docs/release/v1-candidate.md) for API, deployment and verification details.

### Local pilot (Phase 07)

After the regular build and tests, run the documented
[Docker-free local pilot](docs/release/local-pilot.md) against a disposable
native PostgreSQL database and a separate Redis instance. This exercises the
compiled SDK, real browser dashboard, API and BullMQ worker with synthetic data.
CI runs the same pilot; no external deployment or npm publishing is required.

### Cloud pilot (Phase 09)

See the [free cloud pilot preflight](docs/deployment/cloud-pilot.md) for the
managed PostgreSQL connection settings, deployment requirements and provider
limitations. Hosted verification and publication are still pending.
