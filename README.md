<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/dashboard/public/brand/log-drishti-dark.svg" />
  <img alt="LogDrishti" src="apps/dashboard/public/brand/log-drishti.svg" width="340" />
</picture>

# LogDrishti

**See beyond your terminal.**

Open-source, self-hostable application logging and monitoring for developers.

[![Node SDK](https://img.shields.io/npm/v/@logdrishti/node?label=Node%20SDK)](https://www.npmjs.com/package/@logdrishti/node)
[![Express](https://img.shields.io/npm/v/@logdrishti/express?label=Express)](https://www.npmjs.com/package/@logdrishti/express)
[![Socket.IO](https://img.shields.io/npm/v/@logdrishti/socket.io?label=Socket.IO)](https://www.npmjs.com/package/@logdrishti/socket.io)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Status](https://img.shields.io/badge/status-early%20access-orange)](#project-status)

[Documentation](https://mohit31kumar.github.io/logdrishti/) · [Quickstart](docs/guides/quickstart.md) · [Report an issue](https://github.com/mohit31kumar/logdrishti/issues)

</div>

## Why LogDrishti?

Application logs should not be scattered across terminals, servers and services. LogDrishti brings them into a centralized workspace where developers can inspect application output, investigate failures and monitor process connectivity without replacing their existing terminal workflow.

Run the platform on your own infrastructure and connect your Node.js applications through lightweight SDKs.

## Features

| Capability | What you get |
| --- | --- |
| Live logging | Real-time log streaming, history, search, filters and JSON export |
| Application monitoring | Process heartbeats, connectivity status, uptime and memory metrics |
| Node.js capture | Console, stdout, stderr, warnings and uncaught exception monitoring |
| Framework adapters | Optional Express request and Socket.IO lifecycle instrumentation |
| Resilient delivery | Batching, bounded queues, retry backoff and optional disk buffering |
| Data protection | Configurable SDK and server-side redaction |
| Team workspaces | Organizations, projects, role-based access and scoped ingestion keys |
| Administration | Retention policies, event quotas, key rotation and audit activity |

The SDK preserves original terminal output and is designed to fail open when monitoring is unavailable. Redaction is defense in depth, not a guarantee that every secret will be removed.

## SDKs

| Package | Purpose |
| --- | --- |
| [@logdrishti/node](https://www.npmjs.com/package/@logdrishti/node) | Core Node.js SDK, ESM and CommonJS, TypeScript declarations, zero runtime dependencies |
| [@logdrishti/express](https://www.npmjs.com/package/@logdrishti/express) | Express 4/5 request lifecycle logging |
| [@logdrishti/socket.io](https://www.npmjs.com/package/@logdrishti/socket.io) | Socket.IO instrumentation |

### Connect an application

Install the SDK in a Node.js 22+ application:

```bash
npm install @logdrishti/node
```

Create a project and a scoped ingestion key in your own LogDrishti installation. Configure the API base origin and key through private server-side environment variables.

```js
import { initialize } from "@logdrishti/node";

const monitoring = initialize({
  endpoint: process.env.LOGDRISHTI_ENDPOINT,
  apiKey: process.env.LOGDRISHTI_API_KEY,
  service: "example-api",
  environment: "development",
});

console.info("Example application started");
monitoring.log("info", "Sample event", { requestId: "demo" });
```

The service and environment must match the ingestion key. Initialize once before application logging and call `await monitoring.shutdown({ timeoutMs: 5000 })` in your existing graceful shutdown handler. Use HTTPS outside loopback development; never expose keys in frontend code.

For Express applications, install the optional adapter and register it before your routes:

```bash
npm install @logdrishti/express
```

```js
import { requestLogging } from "@logdrishti/express";

app.use(requestLogging(monitoring));
```

See the [Node SDK guide](packages/sdk-node/README.md), [Express guide](packages/sdk-express/README.md) and [Socket.IO guide](packages/sdk-socketio/README.md) for configuration and complete examples.

## How it works

```mermaid
flowchart LR
    A[Node.js applications] --> B[LogDrishti SDK]
    B -->|Authenticated batches| C[Ingestion API]
    C --> D[(PostgreSQL)]
    C --> E[(Redis)]
    E --> F[Maintenance worker]
    F --> D
    D --> C
    C -->|History and live SSE| G[React dashboard]
```

The SDK captures and redacts events before transport. The API authenticates scoped keys and persists events; the dashboard reads authorized history and live streams. Background maintenance uses Redis and BullMQ.

## Technology stack

| Layer | Technologies |
| --- | --- |
| SDK and API | Node.js, TypeScript |
| Dashboard | React, Vite, Tailwind CSS, TanStack Query |
| Storage | PostgreSQL, Sequelize, Umzug |
| Background jobs | Redis, BullMQ |
| Monorepo | pnpm, Turborepo |
| Testing and automation | Vitest, Supertest, Playwright, GitHub Actions |

## Self-hosting

### Requirements

- Node.js 24 LTS and pnpm 11.25.0 for the platform
- PostgreSQL and Redis (native or managed)
- Git and an authorized SMTP sender or local SMTP sandbox
- PM2 and Nginx for the documented native VPS deployment

No Docker required.

```bash
git clone https://github.com/mohit31kumar/logdrishti.git
cd logdrishti
cp .env.example .env
```

Configure the database, Redis, SMTP, application origin and a unique JWT signing key in `.env`. Never commit secrets. Use isolated development services.

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm db:migrate
pnpm db:status
pnpm dev
```

Open the [local dashboard](http://localhost:5173) and check [API readiness](http://127.0.0.1:4000/api/v1/health/ready). Follow the [complete quickstart](docs/guides/quickstart.md) for account verification, key creation and synthetic test logs.

## Documentation

The [official documentation website](https://mohit31kumar.github.io/logdrishti/) is the starting point for developers and operators.

| Guide | Description |
| --- | --- |
| [Quickstart](docs/guides/quickstart.md) | Run the platform and connect a sample application |
| [Platform and API](docs/guides/platform.md) | Accounts, projects, ingestion and dashboard behavior |
| [Native VPS deployment](docs/deployment/native-vps.md) | Deployment and infrastructure configuration |
| [Security](docs/security/baseline.md) | Security model and operational considerations |
| [Troubleshooting](docs/guides/troubleshooting.md) | Diagnose common integration issues |
| [Changelog](CHANGELOG.md) | Release history |

## Project status

LogDrishti is in **public early access**. The SDKs are published on npm and synthetic local and hosted pilots have been verified. Real-world production validation is still pending. The hosted synthetic pilot is not a production service; do not send customer or production data to it.

Future priorities include real-world non-production validation, operational hardening, performance measurements and a potential managed cloud offering. See the [release readiness checklist](docs/release/v1-candidate.md).

## Contributing

Issues, feedback and pull requests are welcome. For substantial changes, open an issue to discuss the approach first. Use synthetic data in tests and never include secrets or private application logs in contributions.

Run the relevant checks before submitting a pull request:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:integration
pnpm exec playwright install chromium
pnpm test:e2e
```

Integration tests require disposable PostgreSQL and Redis services. See the [local pilot guide](docs/release/local-pilot.md) for full-stack verification.

## License and credits

Software is released under the [MIT License](LICENSE).

Created by [Mohit Kumar](https://github.com/mohit31kumar). Official logo artwork comes from [Shaitanishakti Icons](https://github.com/mohit31kumar/shaitanishakti-icons) and is subject to separate [brand usage terms](branding/README.md).

<div align="center">

**Your logs. One workspace.**

</div>
