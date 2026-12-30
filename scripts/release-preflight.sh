#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# No network publication or package.json mutation. Inspect artifacts as a consumer
# would resolve them from node_modules, never through workspace symlinks.
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
pnpm build
for package in @logdrishti/node @logdrishti/express @logdrishti/socket.io; do
  pnpm --filter "$package" pack --pack-destination "$temp"
done
for package in node express socket.io; do
  mkdir -p "$temp/consumer/node_modules/@logdrishti/$package"
  tar -xzf "$temp"/logdrishti-"$package"-*.tgz -C "$temp/consumer/node_modules/@logdrishti/$package" --strip-components=1
done
# Verify public-facing metadata, exports and license, but retain private:true.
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
  assert.equal(m.private,true,"Publication safeguard missing for "+m.name);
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
console.log("Verified SDK pack metadata, licenses, exports, and dependency versions.");
JS
cat > "$temp/consumer/smoke.mjs" <<'JS'
import assert from "node:assert/strict";
import {initialize,validateOptions} from "@logdrishti/node";
import {requestLogging} from "@logdrishti/express";
import {attachSocketLogging} from "@logdrishti/socket.io";
import "@logdrishti/node/register";
for(const fn of [initialize,validateOptions,requestLogging,attachSocketLogging]) assert.equal(typeof fn,"function");
JS
cat > "$temp/consumer/smoke.cjs" <<'JS'
const assert=require("node:assert/strict");
const {initialize,validateOptions}=require("@logdrishti/node");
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
echo "Package preflight complete: packed ESM, CommonJS and TypeScript consumer checks passed; nothing published."
