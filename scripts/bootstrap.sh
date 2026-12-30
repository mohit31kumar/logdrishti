#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -f .env ]]; then
  umask 077
  cp .env.example .env
  echo 'Configure .env, then rerun this script.'
  exit 1
fi
pnpm install --frozen-lockfile
pnpm build
pnpm db:migrate
pnpm db:status
