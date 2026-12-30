# Changelog

## Unreleased — V1 candidate

All packages remain private. No npm publication, public version tag or GitHub
release is implied by this changelog.

- **SDK:** Node console/stdout/stderr and process lifecycle collection with
  original output preserved, ESM/CommonJS/TypeScript entry points, bounded
  memory and optional protected disk spool, retry/acknowledgements, redaction
  and heartbeat. Optional Express and Socket.IO adapters.
- **API:** authenticated multi-organization/project accounts, verified email
  and GitHub identity configuration, scoped write keys, transactional durable
  ingestion, idempotency, roles, audit events, history, SSE cursor replay and
  configured retention.
- **Dashboard:** compact light/dark UI, authentication, live log filtering,
  project and key management, sessions, settings and bounded JSON export.
- **Infrastructure:** native PostgreSQL with Sequelize and Umzug, Redis/BullMQ,
  worker retention, PM2/Nginx preparation, GitHub Actions, no Docker.
- **Phase 07 candidate validation:** disposable native local pilot with a real
  browser, SDK and worker, synthetic outages, password recovery, and log
  cleanup. Key setup examples reflect the actual scoped service/environment;
  browser streaming recovers after a temporary API outage.
- **Dependency hardening:** patched Nodemailer and BullMQ; scoped semver and
  UUID overrides address identified transitive advisories. SMTP keeps TLS
  verification enabled and disallows file and URL content access. CI checks
  runtime and development dependency advisories before the build. Updated
  Vitest to a patched 4.x version and esbuild to a patched release.
- **Phase 08 preparation:** MIT repository metadata, three private package
  tarballs checked through ESM, CommonJS and both TypeScript module modes
  without publishing or linking workspace source files.

See [the local pilot](docs/release/local-pilot.md) and
[V1 release gates](docs/release/v1-candidate.md) for limitations and remaining
operator approvals.
