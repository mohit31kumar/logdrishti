# Phase 10 — Early-access npm SDK release

The hosted synthetic pilot passed. This release makes the SDKs available for
authorized non-production integration; it does not declare the hosted free
pilot ready for commercial or customer workloads.

| Package                 | Initial version |
| ----------------------- | --------------- |
| `@logdrishti/node`      | 0.2.0           |
| `@logdrishti/express`   | 0.1.0           |
| `@logdrishti/socket.io` | 0.1.0           |

All three target Node.js 22+, support JavaScript/TypeScript and ESM/CommonJS,
and use MIT licensing. The adapters depend on the exact packed Node SDK
version. The API, worker, dashboard, database, shared and Redis packages
remain private. No package is published by a push or pull request.

## Initial scope and credential setup

1. Sign in to [npm](https://www.npmjs.com/), enable 2FA, and create or verify
   ownership of the `logdrishti` organization. Select **Unlimited public
   packages (free)**. An unpublished package returning 404 does not imply scope
   ownership.
2. Create an expiring, granular npm access token restricted to the
   `@logdrishti` scope with **Read and write (stage only)** package access;
   grant no unrelated organizations or packages. Keep the token private.
3. In [GitHub environments](https://github.com/mohit31kumar/logdrishti/settings/environments),
   configure `npm-release` to allow deployments from `main` only, then store
   the token as the environment secret `NPM_STAGE_TOKEN`. Never paste a token
   into a chat, issue, source file, or workflow input.

## Prepare and stage

- Merge release changes via a PR and wait for mandatory CI checks.
- Run `bash scripts/release-preflight.sh /absolute/empty/output-directory`
  locally to build the same packages, verify their file allowlist, metadata,
  dependencies, ESM/CommonJS and declaration resolution, and obtain SHA-256
  digests. No registry write is performed by preflight.
- In [LogDrishti npm release](https://github.com/mohit31kumar/logdrishti/actions/workflows/npm-release.yml),
  dispatch on protected `main` with `dry_run=true` first. This validates the
  locked source, audit, lint, types, tests, and tarballs.
- Dispatch with `dry_run=false` to stage the exact tested tarballs with public
  access and provenance. The staging token must not allow direct publication.
  The workflow logs the stage results; inspect the npm staged versions before
  approval. If staging partially succeeds, inspect and approve/reject existing
  stages before using the single-package input to retry.

## Approve and verify

- In npm's staged packages list, review the stage/version and package contents.
  Approve the core Node SDK **first**, then the two optional adapters, using
  your account's 2FA. This is the explicit public registry publication step;
  staged new packages may have a temporary `0.0.0-stage` placeholder.
- Verify package metadata and install from the registry in a clean, unrelated
  temporary consumer directory:
  `npm install @logdrishti/node@0.2.0 @logdrishti/express@0.1.0 @logdrishti/socket.io@0.1.0`.
- Check ESM and CommonJS imports and the `@logdrishti/node/register` preload
  with `LOGDRISHTI_ENABLED=false`; use `tsc --noEmit` with NodeNext for both
  TypeScript module formats. Verify npm provenance and exact adapter dependency
  versions.
- Revoke the first-release staging token after verification. For subsequent
  releases, configure npm trusted publishing (OIDC) separately for the three
  existing packages with this repository/workflow and stage-only permissions.
  Replace the token-based staging step only after testing the trusted publisher
  setup. Version bumps and registry approval remain deliberate.

The npm registry does not permit overwriting a published version. Correct
any issue with a new version rather than attempting to replace an existing
one. No paid npm plan is required for the approved public packages.
