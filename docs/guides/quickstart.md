# Quickstart

This guide starts a **local, disposable, non-production** LogDrishti installation and captures one synthetic log using the published Node SDK. Do not use real customer, employee, authentication or production data.

## 1. Prepare the platform

Install Node.js 24 LTS, pnpm 11.25.0, Git, native PostgreSQL and Redis. Create an isolated development database and a private Redis instance. No Docker is required.

```bash
git clone https://github.com/mohit31kumar/logdrishti.git
cd logdrishti
cp .env.example .env
```

Edit `.env` (never commit it). Configure `DATABASE_URL`, `REDIS_URL`, `HOST=127.0.0.1`, `APP_ORIGIN=http://localhost:5173` and a unique `JWT_SIGNING_KEY` of at least 32 bytes (e.g. generated with `openssl rand -hex 32`). Use a disposable database and strong credentials. Configure an authorized SMTP sender or local SMTP sandbox that supports the configured TLS requirements; manual account verification requires working mail delivery. See the [environment template](../../.env.example).

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm db:migrate
pnpm db:status
pnpm dev
```

Open [the local dashboard](http://localhost:5173). Check [API readiness](http://127.0.0.1:4000/api/v1/health/ready); it returns 200 only when PostgreSQL and Redis are ready. Keep all processes local and separate from production.

## 2. Create a project and scoped key

1. Register and verify a local test account. Sign in to the dashboard.
2. Select your personal workspace or create an organization. Create a project for synthetic testing.
3. Open **API keys** and create a write-only key for service `example-api` and environment `development`.
4. Copy the key securely when it is shown. Never put it in frontend code, Git or terminal log messages.

## 3. Install the SDK

In a separate, disposable Node.js 22+ application folder:

```bash
npm init -y
npm install --save-exact @logdrishti/node@0.2.1
```

Create a private local `.env` file. Add it to your application's `.gitignore` and set restrictive permissions. Replace the placeholder with your local ingestion key:

```dotenv
LOGDRISHTI_ENABLED=true
LOGDRISHTI_ENDPOINT=http://127.0.0.1:4000
LOGDRISHTI_API_KEY=YOUR_LOCAL_INGESTION_KEY
LOGDRISHTI_SERVICE=example-api
LOGDRISHTI_ENVIRONMENT=development
```

Use the API base origin (not the dashboard URL or the full ingestion route). Non-loopback endpoints require valid HTTPS. Keep secrets server-side only.

Create `demo.mjs`:

```js
import { initialize } from "@logdrishti/node";

if (process.env.LOGDRISHTI_ENABLED === "true" &&
    process.env.LOGDRISHTI_ENVIRONMENT === "development") {
  const monitoring = initialize({
    endpoint: process.env.LOGDRISHTI_ENDPOINT,
    apiKey: process.env.LOGDRISHTI_API_KEY,
    service: process.env.LOGDRISHTI_SERVICE,
    environment: process.env.LOGDRISHTI_ENVIRONMENT,
    diskBuffer: { enabled: false },
    redaction: { enabled: true, useDefaults: true },
  });
  console.info("Synthetic example: server started");
  console.error("Synthetic example: test failure");
  await monitoring.flush({ timeoutMs: 5000 });
  await monitoring.shutdown({ timeoutMs: 5000 });
} else {
  console.info("Monitoring disabled");
}
```

```bash
node --env-file=.env demo.mjs
```

The explicit opt-in check prevents initialization outside the demonstration environment. For your real service, initialize once before application logging and call shutdown inside its existing graceful shutdown handler **after** new work has been stopped.

## 4. Verify the dashboard

Select the project, filter to `example-api` and `development`, and check that both synthetic messages appeared. Confirm the original terminal messages are unchanged. If the messages fail to arrive, see [troubleshooting](troubleshooting.md).

## 5. Integrate optional adapters

If your application uses Express, install `@logdrishti/express@0.1.1` and follow the [Express integration](../../packages/sdk-express/README.md). For Socket.IO use `@logdrishti/socket.io@0.1.1` and follow the [Socket.IO integration](../../packages/sdk-socketio/README.md). Both adapters use the same initialized Node SDK instance.

## Next steps

- [Node SDK configuration and compatibility](../../packages/sdk-node/README.md).
- [Security and platform behavior](platform.md).
- [Native staging deployment](../deployment/native-vps.md).
- [Synthetic acceptance pilot](../release/local-pilot.md) with automated coverage. The real B2B pilot is paused; do not connect workplace applications to the hosted demo.
