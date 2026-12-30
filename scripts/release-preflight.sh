#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# No network publication or package.json mutation. Build artifacts into a temporary
# directory and inspect both CJS and ESM entry points. Internal packages stay private.
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
pnpm build
for package in @logdrishti/node @logdrishti/express @logdrishti/socket.io; do
  pnpm --filter "$package" pack --pack-destination "$temp"
done
node --input-type=module - <<'JS'
import {readFileSync} from "node:fs";
for (const pkg of ["sdk-node","sdk-express","sdk-socketio"]) {
  const m=JSON.parse(readFileSync("packages/"+pkg+"/package.json","utf8"));
  if(m.private!==true) throw Error("Publication safeguard missing for "+m.name);
}
JS
mkdir -p "$temp/node"; tar -xzf "$temp"/logdrishti-node-*.tgz -C "$temp/node"
node -e 'const m=require(process.argv[1]); if(typeof m.initialize!=="function") process.exit(1)' "$temp/node/package/dist/index.cjs"
node --input-type=module -e 'import {pathToFileURL} from "node:url"; const m=await import(pathToFileURL(process.argv[1])); if(typeof m.initialize!=="function") process.exit(1)' "$temp/node/package/dist/index.js"
echo "Package preflight complete; nothing published."
