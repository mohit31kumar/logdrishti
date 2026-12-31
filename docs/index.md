# See beyond your terminal.

LogDrishti is an open-source, self-hostable application logging and monitoring platform for Node.js. Stream your application logs into a searchable dashboard without opening the monitored server's terminal.

**Early access.** The three npm SDKs are publicly available. Synthetic local and hosted pilots have been verified; real B2B staging and production readiness have not. Use a local or explicitly authorized non-production installation with synthetic data.

## Choose your starting point

- [Quickstart](guides/quickstart.md) — run LogDrishti locally, create a scoped ingestion key and send your first synthetic log.
- [Node SDK](../packages/sdk-node/README.md) — capture console output, streams and process events; configure buffering and redaction.
- [Express adapter](../packages/sdk-express/README.md) — capture HTTP request lifecycle metadata without request bodies.
- [Socket.IO adapter](../packages/sdk-socketio/README.md) — observe connection and disconnection lifecycle without socket payloads.
- [Native VPS deployment](deployment/native-vps.md) — run PostgreSQL, Redis, API, worker and dashboard without Docker.
- [API and security](guides/platform.md) — understand project scopes, log queries, sessions and operating boundaries.

## Architecture at a glance

The SDK runs inside the monitored service, preserves its original terminal output and sends bounded batches over outbound HTTPS to a scoped ingestion endpoint. The API validates and redacts logs, acknowledges durable PostgreSQL writes, and uses Redis to coordinate live streams and rate limits. A separate BullMQ worker handles background maintenance; a React dashboard provides filtering, history and live logs over server-sent events.

No inbound ports are required on a monitored application. LogDrishti does not provide remote shell or command execution.

## Published packages

| Package | Latest verified release | Runtime |
| --- | --- | --- |
| [@logdrishti/node](https://www.npmjs.com/package/@logdrishti/node) | 0.2.1 | Node.js 22+ |
| [@logdrishti/express](https://www.npmjs.com/package/@logdrishti/express) | 0.1.1 | Express 4/5, Node.js 22+ |
| [@logdrishti/socket.io](https://www.npmjs.com/package/@logdrishti/socket.io) | 0.1.1 | Socket.IO, Node.js 22+ |

The platform itself uses Node.js 24 and pnpm 11.25.0. Internal application packages are not published to npm. See the [release runbook](release/npm.md) and [changelog](../CHANGELOG.md).

## What's next

Phase 11 is a proposed isolated, non-production application pilot; implementation is paused while the documentation is updated. The personal hosted demo must not receive workplace or customer logs. Review [pilot gates](release/b2b-pilot.md) before expanding use.
