#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# No network publication or package.json mutation. Inspect artifacts as a consumer
# would resolve them from node_modules, never through workspace symlinks.
# An optional absolute, empty output directory receives the exact tested packs.
if (( $# > 1 )); then echo "Usage: $0 [absolute-empty-output-directory]" >&2; exit 1; fi
output="${1:-}"
if [[ -n "$output" ]]; then
  [[ "$output" = /* ]] || { echo "Output directory must be absolute" >&2; exit 1; }
  mkdir -p "$output"
  [[ -z "$(ls -A "$output")" ]] || { echo "Output directory must be empty" >&2; exit 1; }
fi
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
pnpm build
for package in @logdrishti/node @logdrishti/express @logdrishti/socket.io; do
  pnpm --filter "$package" pack --pack-destination "$temp"
done
for package in node express socket.io; do
  mkdir -p "$temp/consumer/node_modules/@logdrishti/$package"
  tarball=("$temp"/logdrishti-"$package"-*.tgz)
  [[ "${#tarball[@]}" -eq 1 && -f "${tarball[0]}" ]]
  # Only compiled code/declarations and required public metadata may ship.
  tar -tzf "${tarball[0]}" | while IFS= read -r entry; do
    case "$entry" in
      package/package.json|package/README.md|package/LICENSE|package/dist/*.js|package/dist/*.cjs|package/dist/*.d.ts|package/dist/*.d.cts) ;;
      *) echo "Unexpected release archive entry: $entry" >&2; exit 1 ;;
    esac
  done
  tar -xzf "${tarball[0]}" -C "$temp/consumer/node_modules/@logdrishti/$package" --strip-components=1
done
# Verify public-facing metadata, exports, license, and release allowlist.
node --input-type=module - "$temp/consumer" <<'JS'
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {join} from "node:path";
const root = process.argv[2];
const read = (name) => JSON.parse(readFileSync(join(root,"node_modules/@logdrishti",name,"package.json"),"utf8"));
const node = read("node");
for (const name of ["node","express","socket.io"]) {
  const directory=join(root,"node_modules/@logdrishti",name);
  const m=read(name);
  assert.equal(m.name,"@logdrishti/"+name);
  assert.equal(m.private,false,"SDK allowlist is not public: "+m.name);
  assert.equal(m.publishConfig.access,"public");
  assert.equal(m.publishConfig.registry,"https://registry.npmjs.org");
  assert.match(m.version,/^\d+\.\d+\.\d+$/);
  assert(m.description && m.repository?.url && m.bugs?.url);
  assert(!Object.values(m.dependencies ?? {}).some(value=>value.startsWith("workspace:")));
  assert.equal(m.engines.node,">=22");
  assert.equal(m.license,"MIT");
  assert(existsSync(join(directory,"LICENSE")));
  assert(existsSync(join(directory,"README.md")));
  for(const p of [m.main,m.module,m.types]) assert(existsSync(join(directory,p)), "Missing packed entry "+p);
  for(const variants of Object.values(m.exports)) for(const format of ["import","require"]){
    assert(existsSync(join(directory,variants[format].default)));
    assert(existsSync(join(directory,variants[format].types)));
  }
  if(name!=="node") assert.equal(m.dependencies["@logdrishti/node"],node.version,"Packed adapter must depend on the packed SDK version");
}
for (const dir of ["apps", "packages", "examples"]) {
  const {readdirSync}=await import("node:fs");
  for (const entry of readdirSync(dir,{withFileTypes:true})) {
    if (!entry.isDirectory()) continue;
    const path=join(dir,entry.name,"package.json");
    if (!existsSync(path)) continue;
    const m=JSON.parse(readFileSync(path,"utf8"));
    if (["@logdrishti/node","@logdrishti/express","@logdrishti/socket.io"].includes(m.name)) continue;
    assert.equal(m.private,true,"Non-SDK workspace must remain private: "+m.name);
  }
}
console.log("Verified SDK pack metadata, licenses, exports, dependency versions and private internal workspaces.");
JS
cat > "$temp/consumer/smoke.mjs" <<'JS'
import assert from "node:assert/strict";
import {initialize,validateOptions,SDK_VERSION} from "@logdrishti/node";
import {readFileSync} from "node:fs";
assert.equal(SDK_VERSION,JSON.parse(readFileSync(new URL("./node_modules/@logdrishti/node/package.json",import.meta.url),"utf8")).version);
import {requestLogging} from "@logdrishti/express";
import {attachSocketLogging} from "@logdrishti/socket.io";
import "@logdrishti/node/register";
for(const fn of [initialize,validateOptions,requestLogging,attachSocketLogging]) assert.equal(typeof fn,"function");
JS
cat > "$temp/consumer/smoke.cjs" <<'JS'
const assert=require("node:assert/strict");
const {initialize,validateOptions,SDK_VERSION}=require("@logdrishti/node");
assert.equal(SDK_VERSION,require("./node_modules/@logdrishti/node/package.json").version);
const {requestLogging}=require("@logdrishti/express");
const {attachSocketLogging}=require("@logdrishti/socket.io");
require("@logdrishti/node/register");
for(const fn of [initialize,validateOptions,requestLogging,attachSocketLogging]) assert.equal(typeof fn,"function");
JS
LOGDRISHTI_ENABLED=false node "$temp/consumer/smoke.mjs"
LOGDRISHTI_ENABLED=false node "$temp/consumer/smoke.cjs"
cat > "$temp/consumer/smoke.mts" <<'TS'
import {initialize, type SdkOptions, type LogDrishtiClient} from "@logdrishti/node";
import {requestLogging} from "@logdrishti/express";
import {attachSocketLogging} from "@logdrishti/socket.io";
declare const settings: SdkOptions;
declare const client: LogDrishtiClient;
const instance: LogDrishtiClient=initialize(settings);
requestLogging(instance);
attachSocketLogging({on(){},off(){}},client);
TS
cp "$temp/consumer/smoke.mts" "$temp/consumer/smoke.cts"
pnpm exec tsc --noEmit --strict --module NodeNext --moduleResolution NodeNext --target ES2022 "$temp/consumer/smoke.mts" "$temp/consumer/smoke.cts"
if [[ -n "$output" ]]; then
  cp "$temp"/logdrishti-*.tgz "$output/"
  (cd "$output" && sha256sum logdrishti-*.tgz > SHA256SUMS && cat SHA256SUMS)
fi
echo "Package preflight complete: packed ESM, CommonJS and TypeScript consumer checks passed; nothing published."
