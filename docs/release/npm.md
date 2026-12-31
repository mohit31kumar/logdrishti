# npm SDK releases — Phase 10 and 10.1

The first public early-access releases were published on 31 December 2026.
The hosted synthetic pilot is not a commercial or production service.

| Package                 | Initial release   |
| ----------------------- | ----------------- |
| `@logdrishti/node`      | 0.2.0             |
| `@logdrishti/express`   | 0.1.0             |
| `@logdrishti/socket.io` | 0.1.0             |

The approved Phase 10.1 patch candidates are Node 0.2.1, Express 0.1.1 and
Socket.IO 0.1.1. They are not public until maintainer approval in npm.

All three target Node.js 22+, support JavaScript/TypeScript and ESM/CommonJS,
and use MIT licensing. The adapters depend on the exact packed Node SDK
version. The API, worker, dashboard, database, shared and Redis packages
remain private. No package is published by a push or pull request.

## One-time trusted publisher configuration

In npm's package settings for **each** of the three existing public packages,
add a GitHub Actions trusted publisher:

| Field                | Exact value              |
| -------------------- | ------------------------ |
| Organization or user | `mohit31kumar`           |
| Repository           | `logdrishti`             |
| Workflow filename    | `npm-release.yml`        |
| Environment          | `npm-release`            |
| Allowed actions      | `npm stage publish` only |

Do not enable direct `npm publish` or dist-tag management. npm requires
interactive 2FA for account governance. Keep the existing GitHub environment
restricted to the exact protected `main` branch. Read the official
[trusted publishing documentation](https://docs.npmjs.com/trusted-publishers/).

In [LogDrishti npm release](https://github.com/mohit31kumar/logdrishti/actions/workflows/npm-release.yml),
dispatch from `main`, with `mode=verify-trust` and `package=all`.
The isolated release job exchanges a GitHub OIDC identity for a short-lived,
package-scoped npm token using the official registry exchange API, discards
it in memory, and logs only per-package success. No package upload, version
change, tag change, or publication occurs. This checks all three trust
relationships without inventing a new version.

A successful token exchange confirms live authentication, but npm requires a
new trusted publisher to complete its first successful publish within two days
of configuration to bind the immutable repository identity. A dry-run alone
does not prove that OIDC trust works, and an exchange alone is not permanent
validation. Complete the first OIDC-staged release and manual npm 2FA approval
within that window (or recreate an expired trust configuration).

After all three packages are successfully published and verified from npm,
revoke the temporary first-release granular token and delete the obsolete
`NPM_STAGE_TOKEN` secret from the GitHub `npm-release` environment. Avoid
unrelated tokens or secrets. The new workflow no longer reads that secret or
any persistent npm credential.

## Version management

- Follow semantic versioning for the SDKs (independent versions). Choose
  a new patch/minor/major version only for packages that are actually changing.
  Early-access 0.x versions are not a declaration of production V1 readiness.
- Bump the selected package's `version` in its manifest. When bumping the Node
  SDK, update `SDK_VERSION` in the SDK source; the user-agent derives from it.
  Adapter workspace dependencies are resolved by pnpm pack to the exact Node
  package version; bump and stage an adapter when its packed core dependency
  or its code changes. If staging only adapters, first ensure the required
  core version is already public.
- Record the change in `CHANGELOG.md` and merge the PR through required CI.
- The release workflow rejects a selected version that already exists on npm
  or does not advance the latest stable version before staging anything.
  Choose a single package when the others have not been bumped.
- Never overwrite an existing version or republish old versions. No automatic
  version bump, tag change, direct publish, or npm approval is performed by CI.

## Prepare and stage

- Run `bash scripts/release-preflight.sh /absolute/empty/output-directory`
  locally to build the packages, verify the file allowlist, public metadata,
  dependencies, ESM/CommonJS and declaration resolution, and obtain SHA-256
  digests. No registry write is performed by preflight.
- Dispatch the workflow with `mode=dry-run` first. The build job (which cannot
  request an OIDC token) verifies locked dependencies, audit, lint, types,
  tests, tarballs and versions embedded in the SDK. The exact verified packs
  and checksums are retained for one day as a GitHub Actions artifact.
- When ready for the next version, dispatch with `mode=stage` and the approved
  package selection. The protected release job alone has `id-token: write`.
  It verifies OIDC trust, downloads the exact tested artifact, verifies its
  hashes, checks all selected registry versions, then uses npm's native OIDC
  staging and signs provenance. It never reads a long-lived npm token.
- If staging partially succeeds, inspect and approve/reject existing stages
  before choosing a specific unpublished package to retry.

## Approve and verify

- In npm's staged packages list, review the stage/version and package contents.
  Approve the core Node SDK **first** if included, then the optional adapters,
  using your account's 2FA. This is the public registry publication step.
- Verify fresh installation from the registry in a clean temporary consumer.
  For the initial release:
  `npm install @logdrishti/node@0.2.0 @logdrishti/express@0.1.0 @logdrishti/socket.io@0.1.0`.
- Check ESM and CommonJS imports and the `@logdrishti/node/register` preload
  with `LOGDRISHTI_ENABLED=false`; use `tsc --noEmit` with NodeNext for both
  TypeScript module formats. Verify npm provenance, tarball checksums, and
  exact adapter dependency versions. Record results in the release changelog.

The initial installation, package checksums, import modes, TypeScript types
and exact dependency resolution were verified from npm on 31 December 2026.
No paid npm plan is required for the approved public packages.
