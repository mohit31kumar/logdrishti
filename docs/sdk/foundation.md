# SDK foundation

**Historical Phase 01/02 record.** All three early-access SDKs are now published; use the [current Node SDK](../../packages/sdk-node/README.md) and the [release runbook](../release/npm.md).

The three provisional SDK packages are private. Phase 01 originally provided only types and configuration validation. Phase 02 implements the core Node SDK; see [Phase 02](phase-02.md). Adapters still export readiness markers and types. Importing any package does not patch console, attach process handlers or make network calls. The validator rejects non-HTTPS remote endpoints and URL-embedded credentials (loopback HTTP is allowed only for local development).

Build with pnpm build, then test both ESM and CommonJS:

```bash
node examples/node-esm/index.mjs
node examples/node-commonjs/index.cjs
```

Do not use with live customer workloads.
