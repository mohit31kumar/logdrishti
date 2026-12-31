# npm SDK releases — Phase 10 and 10.1

The first public early-access releases were published on 31 December 2026.
The hosted synthetic pilot is not a commercial or production service.

| Package                 | Initial release | Latest verified release |
| ----------------------- | --------------- | ----------------------- |
| `@logdrishti/node`      | 0.2.0           | 0.2.1                   |
| `@logdrishti/express`   | 0.1.0           | 0.1.1                   |
| `@logdrishti/socket.io` | 0.1.0           | 0.1.1                   |

The Phase 10.1 patch versions were staged via OIDC and published on 31 December
2026 after maintainer 2FA approval. All three public latest tags were verified.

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

### Final credential cleanup record — 31 December 2026

- GitHub `npm-release` environment: verified to contain no secrets; protected `main` is the only allowed deployment branch.
- Obsolete `NPM_STAGE_TOKEN` GitHub secret: removed.
- Original npm granular staging token: revoked, as confirmed by the maintainer on 31 December 2026 (not independently inspected in the npm account).
- [Post-removal OIDC verification run #8](https://github.com/mohit31kumar/logdrishti/actions/runs/53013501130): successful exchanges for all three packages; staging not attempted.
- [Post-release main CI](https://github.com/mohit31kumar/logdrishti/actions/runs/53013711831): verification and dashboard deployment succeeded.

**Status: Phase 10.1 credential cleanup complete.** Future releases use trusted publishing with stage-only OIDC permissions and manual npm 2FA approval. No legacy token is needed; unrelated credentials remain untouched.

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
  For the verified Phase 10.1 release:
  `npm install @logdrishti/node@0.2.1 @logdrishti/express@0.1.1 @logdrishti/socket.io@0.1.1`.
- Check ESM and CommonJS imports and the `@logdrishti/node/register` preload
  with `LOGDRISHTI_ENABLED=false`; use `tsc --noEmit` with NodeNext for both
  TypeScript module formats. Verify npm provenance, tarball checksums, and
  exact adapter dependency versions. Record results in the release changelog.

The initial installation, package checksums, import modes, TypeScript types
and exact dependency resolution were verified from npm on 31 December 2026.
No paid npm plan is required for the approved public packages.

## Phase 10.1 release verification — 31 December 2026

- [OIDC verification](https://github.com/mohit31kumar/logdrishti/actions/runs/53008784871) passed for all packages without modifying the registry.
- [Patch PR #6](https://github.com/mohit31kumar/logdrishti/pull/6) and its required CI passed; release source commit `647cf984b2163848ab3d9588b3a45e66b15edac5`.
- [Stage-only release run #7](https://github.com/mohit31kumar/logdrishti/actions/runs/53011012011) passed OIDC, duplicate/version checks, verified artifact transfer and signed provenance; the maintainer approved all stages.
- A fresh npm consumer install succeeded. Latest tags, exact adapter dependency on Node SDK 0.2.1, ESM/CommonJS and both NodeNext TypeScript declaration formats, disabled preload and MIT license checks passed. Downloaded archives matched CI SHA-256 and staging SHA-1; lockfile SHA-512 integrity matched. `npm audit signatures` verified all three registry signatures and provenance attestations.
- The three downloaded tarball SHA-256 values:

  ```text
  7da7315dd5b40bbb6b2809bcc078d85d192da6d607d4f209df59d57bbb022fe9  logdrishti-node-0.2.1.tgz
  c097a9f79f5cd337028fa737d928bac3357da9e6e0aba6750778f19749ed88fc  logdrishti-express-0.1.1.tgz
  0504d6a7390d15ff52eab751f3543e2db7c6c023c84229ea3cca9a543e790a57  logdrishti-socket.io-0.1.1.tgz
  ```

- No real B2B workload is authorized by this SDK release; the hosted deployment remains a synthetic pilot.
