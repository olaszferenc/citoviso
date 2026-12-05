#!/usr/bin/env bash
# Futószalag — the whole daily sheet in one go (doctrine: ops/lanc/DOKTRINA.md):
#   ① the DEV half here (cron-run logs, contact source health, crontab drift; no DB),
#   ② the PROD half on the box, read-only (stations + DB coverage + systemd units).
# Usage: bash ops/lanc/meres.sh [--json]
# Before the measuring code is deployed the prod half goes through stdin (ops/lanc/prod-bundle.mjs:
# only src/pipeline/* inlined, the rest resolves on the box); nothing is written on the box.
set -euo pipefail
cd "$(dirname "$0")/../.."
nice -n 10 npx tsx scripts/futoszalag.mts --helyi "$@"
echo
if ssh citoprod 'test -f /opt/citoviso/app/src/pipeline/coverage.ts'; then
  ssh citoprod "cd /opt/citoviso/app && sudo -u citoviso nice -n 10 npx tsx scripts/futoszalag.mts $*"
else
  node ops/lanc/prod-bundle.mjs \
    | ssh citoprod "cd /opt/citoviso/app && sudo -u citoviso nice -n 10 node --import tsx --input-type=module - $*"
fi
