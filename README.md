# LogDrishti

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/dashboard/public/brand/log-drishti-dark.svg" />
  <img alt="LogDrishti" src="apps/dashboard/public/brand/log-drishti.svg" width="240" />
</picture>

Brand artwork by Mohit Kumar, from [Shaitanishakti Icons](https://github.com/mohit31kumar/shaitanishakti-icons). See [brand usage terms](branding/README.md).

See beyond your terminal. An independent, self-hostable application logging and monitoring platform, with a future managed cloud offering. This repository is public for development. Official V1 production operation remains a separate milestone.

**Status: Public early-access SDKs — hosted synthetic pilot verified; production pilot pending.** Includes the Node SDK, authenticated ingestion, multi-tenant accounts, live dashboard, scoped keys, session monitoring, and maintenance worker. The free hosted synthetic pilot is not a production service. Do not connect production applications until the staging/security/pilot gates have been passed.

## Documentation

[Read the official documentation](https://mohit31kumar.github.io/logdrishti/) — start with the [local quickstart](docs/guides/quickstart.md), [platform and API reference](docs/guides/platform.md), [SDK guides](packages/sdk-node/README.md), [troubleshooting](docs/guides/troubleshooting.md), and [native VPS deployment](docs/deployment/native-vps.md).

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

The latest verified SDK releases are available on npm: [@logdrishti/node](https://www.npmjs.com/package/@logdrishti/node) (0.2.1), [@logdrishti/express](https://www.npmjs.com/package/@logdrishti/express) (0.1.1), and [@logdrishti/socket.io](https://www.npmjs.com/package/@logdrishti/socket.io) (0.1.1). Internal workspaces remain private. Subsequent versions use a manual, main-only staged workflow with npm trusted publishing and maintainer 2FA approval. See [npm release instructions](docs/release/npm.md). MIT license.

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
limitations. The hosted synthetic pilot has been verified; real commercial and production operation is still pending. The proposed [Phase 11 B2B pilot](docs/release/b2b-pilot.md) is paused while documentation is updated.
