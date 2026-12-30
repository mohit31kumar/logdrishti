# SDK foundation

The three provisional SDK packages are private. The Node SDK exports types, a configuration validator and `SDK_READY=false`; adapters export readiness markers and types. Importing any package does not patch console, attach process handlers or make network calls. No initialize() implementation is provided until Phase 02. The validator rejects non-HTTPS remote endpoints and URL-embedded credentials (loopback HTTP is allowed only for local development).

Build with pnpm build, then test both ESM and CommonJS:

```bash
node examples/node-esm/index.mjs
node examples/node-commonjs/index.cjs
```

Do not use with live customer workloads.
