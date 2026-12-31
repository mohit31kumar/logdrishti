# Changelog

## 2026-12-31 — Phase 10.1 OIDC patch release

- Isolated tokenless npm OIDC release workflow with explicit trust verification
  and deliberate maintainer 2FA approval.
- Reject previously published versions and backwards latest tags before staging.
  Retain exact verified tarballs and checksums for release review.
- Synchronize the Node SDK transport user-agent with the exported SDK version,
  and test the outgoing header. Published `@logdrishti/node@0.2.1`,
  `@logdrishti/express@0.1.1` and `@logdrishti/socket.io@0.1.1`; the adapters
  pack with an exact dependency on Node SDK 0.2.1.
- All three packages were staged using OIDC only in [release run 53011012011](https://github.com/mohit31kumar/logdrishti/actions/runs/53011012011),
  then published by maintainer 2FA approval. Fresh public npm installs,
  SHA-256/SHA-1/SHA-512 checks, ESM/CommonJS/preload, TypeScript NodeNext,
  exact adapter dependencies, npm registry signatures and provenance
  attestations all passed. The obsolete GitHub environment secret was removed and main-only
  deployment protection retained. On 31 December 2026 the maintainer confirmed
  revocation of the original npm granular staging token. The [post-cleanup
  OIDC check](https://github.com/mohit31kumar/logdrishti/actions/runs/53013501130)
  verified all three token exchanges without staging. Credential cleanup is
  recorded as complete; npm account revocation is maintainer-confirmed.

## 2026-12-31 — First public SDK release

- Published `@logdrishti/node@0.2.0`, `@logdrishti/express@0.1.0` and
  `@logdrishti/socket.io@0.1.0` with signed GitHub Actions provenance.
- Verified public npm installation, exact adapter dependencies, downloaded
  tarball checksums, ESM and CommonJS imports, and TypeScript declarations.
- Completed a hosted synthetic log ingestion and dashboard pilot. The free
  hosted environment is not approved for real commercial/customer workloads.

## Earlier — V1 candidate implementation

The core application and internal workspace packages are not published.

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
