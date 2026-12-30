#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Run after reviewing and checking out the desired version and backing up PostgreSQL.
test -f .env
pnpm install --frozen-lockfile
pnpm build
pnpm db:migrate
pm2 reload ecosystem.config.cjs --update-env
