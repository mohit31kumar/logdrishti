# LogDrishti

See beyond your terminal. An independent, self-hostable application logging and monitoring platform, with a future managed cloud offering. This repository is public for development. Official V1 and npm releases require separate approval.

**Status: Phase 01 foundation, not production ready.** No log capture, ingestion, authentication, authorization, live log streaming, real maintenance jobs, or published SDKs yet. Do not connect production applications or expose the platform publicly. The dashboard shows real database/Redis connectivity only.

## Requirements

- Node.js 24 LTS and pnpm 11.25.0 (pinned bootstrap version)
- PostgreSQL and Redis running natively or as managed services
- Git, Linux shell for deployment; PM2 and Nginx for native deployment
- No Docker or Docker Compose

```bash
cp .env.example .env
# Configure PostgreSQL and Redis credentials in .env; never commit it.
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

Unit/API tests use Vitest and Supertest; integration tests require real services, and Playwright tests mock infrastructure requests to verify the dashboard. GitHub Actions runs all checks without container services. See [deployment](docs/deployment/native-vps.md), [architecture](docs/architecture/phase-01.md), [security](docs/security/baseline.md), [SDK](docs/sdk/foundation.md), and [API](docs/api/foundation.md).

## Scope and release

The SDK package names are provisional; ownership of the @logdrishti npm scope must be confirmed before release. All workspace packages are private as a publication safeguard. No automatic publishing or deployments. MIT license.
