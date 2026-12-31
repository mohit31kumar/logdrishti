# Phase 07 — Docker-free local acceptance pilot

The pilot uses synthetic accounts and log data only. It runs against native
PostgreSQL and Redis, the compiled Express API, the compiled React dashboard in
Chromium, a real Node SDK child process and the compiled BullMQ worker. The API
uses a test-only in-memory mail transport (no emails leave the machine), and the
SDK uses a local relay to reproduce network failure. Browser API requests are
not mocked. No actual B2B project, provider credentials, public hosting, remote
terminal access, or package publication is involved.

## Run on an existing native development machine

Prerequisites: Node 24, pnpm 11, native PostgreSQL, native Redis and Chromium
(via Playwright). Use a **disposable** database and dedicated Redis instance.
Do not point the script at a production or shared Redis/database. The pilot
rejects non-loopback addresses, databases other than `logdrishti_pilot`, and
Redis other than port 6381/database 0. Explicit disposable-data consent is
required because the worker deletes expired data.

On a local PostgreSQL installation, create a disposable role and database using
your local PostgreSQL administrator. Example (run the role command interactively
to set a password):

```bash
sudo -u postgres createuser --pwprompt logdrishti_pilot
sudo -u postgres createdb -O logdrishti_pilot logdrishti_pilot
redis-server --bind 127.0.0.1 --port 6381 --save "" --appendonly no
```

Leave the dedicated Redis process running in a separate terminal. Never restart
or flush your normal Redis server to prepare this pilot.

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm exec playwright install chromium

export LOGDRISHTI_PILOT_DISPOSABLE=true
export PILOT_DATABASE_URL='postgresql://logdrishti_pilot:YOUR_LOCAL_PASSWORD@127.0.0.1:5432/logdrishti_pilot'
export PILOT_REDIS_URL='redis://127.0.0.1:6381/0'
pnpm test:pilot
```

The script migrates the disposable database, starts a loopback application on a
random available port, launches Chromium and the queue worker, and stops its
processes when finished. It removes temporary SDK spools, but database pilot
records are retained for inspection; discard or recreate the **dedicated pilot**
database between repeated runs (registration limits apply). Stop the dedicated
Redis process once the pilot is complete. For CI, the runner provisions and
discards its own native PostgreSQL database and Redis instance.

## Acceptance scenarios

- Real browser registration, verification and login, personal organization,
  project creation, and one-time scoped API key.
- Actual SDK console/stdout/stderr/manual logging, Express response and Socket.IO
  connection adapter hooks with in-process fixture events, unchanged terminal
  output, and redaction before persisted log history. The fixture adapter events
  are not a real external Socket.IO connection test.
- Browser live stream, level filter, buffered delivery after interrupted
  network transport, and reconnect with cursor replay after API outage.
- Synthetic 100-event burst and eventual durable persistence; timing is a smoke
  measurement, not a load benchmark or production sizing result.
- Actual process heartbeat, graceful shutdown, uncaught exception preserving
  native process exit, prior acknowledged log surviving that exit, and a
  backdated test session to simulate the offline timeout. Final fatal log
  delivery is best-effort, and a disconnected process is not proof of a crash.
- Actual queue-worker retention: physical expired log deletion while the
  independent deduplication receipt remains.

Existing CI also verifies tenant isolation, role restrictions, cross-instance
replay, key revocation, refresh token reuse, log retention, SDK internals and
built ESM/CommonJS packages. Live SMTP/identity-provider credentials, real
B2B traffic, real staging TLS/reverse-proxy setup and production-scale
performance require separate operator approval and verification.

## Release boundary (historical Phase 07)

This section preserves the original pre-publication validation procedure. The SDKs have since been published; for registry-based installation see the [quickstart](../guides/quickstart.md) and [release evidence](npm.md).

Run `bash scripts/release-preflight.sh` to verify private tarballs without
publishing. Official npm names, namespace ownership, public package versions,
GitHub release, external deployments and SaaS are not authorized by this pilot.

### Local integration with a non-production application copy

If you want to try the Node SDK without a registry release, build and pack the
private SDK from this checkout:

```bash
pnpm build
mkdir -p /tmp/logdrishti-local-packs
pnpm --filter @logdrishti/node pack --pack-destination /tmp/logdrishti-local-packs
```

From a **non-production** B2B application checkout, install the generated
`logdrishti-node-*.tgz` using its exact filename (e.g. `pnpm add
/tmp/logdrishti-local-packs/logdrishti-node-0.2.1.tgz`). Run the normal local
LogDrishti stack as described in the root README; the automated pilot itself
shuts down when finished. Configure real local mail delivery or a local SMTP
sandbox for manual account verification. Create an ingestion key from your
dashboard and set its exact scope through application environment variables.
Do not commit credentials, and keep all testing on synthetic or authorized
non-production data.
