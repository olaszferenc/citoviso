#!/usr/bin/env bash
# ZART-RUN — the closed-lodging check before the send (cit97b73b2b, Production-koordinátor 12-08), cron-safe.
#   1) zart-check.mts: the owner's page + the send queue on Google Maps (name + town; free, a headless browser here)
#      → out/run-<ts>/writes.jsonl (op disqualify, only for „Végleg bezárt” on the lead's own place)
#   2) the chain's apply.mjs --only disqualify (the console's POST /lead/:id/disqualify; the lead's waiting rows are
#      cancelled by the console); LIVE only with APPLY_GO=1 (coordinator's permission, §0.3).
# Guards: STOP file out/STOP; one instance (flock); load / memory guard; ≤ ZART_LIMIT places a run.
#   ops/lanc/crontab.txt (# lanc:zart) — runs from the MAIN tree /home/citoviso/citoviso
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
OUT=${ZART_OUT:-/home/citoviso/rc-briefs/uj-lanc/zart/out}   # the data lives outside the repo
export ZART_OUT=$OUT
mkdir -p "$OUT"
[[ -f $OUT/STOP ]] && { echo "$(date -Is) STOP"; exit 0; }
exec 9>"$OUT/.run.lock"
flock -n 9 || { echo "$(date -Is) fut már egy példány"; exit 0; }
LOADMAX=${LOADMAX:-60}
MEMMIN_MB=${MEMMIN_MB:-3072}
load=$(cut -d' ' -f1 /proc/loadavg); mem=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
if (( ${load%.*} > LOADMAX )) || (( mem < MEMMIN_MB )); then echo "$(date -Is) terhelés $load / szabad $mem MB — kihagyom"; exit 0; fi

cd "$D/../../.."   # the repo root: zart-check imports the landed name rule (src/scraper/contactEvidence.ts)
res=$(nice -n 19 timeout 3000 npx tsx "$D/zart-check.mts" --limit "${ZART_LIMIT:-40}" 2>&1 | tail -2)
echo "$(date -Is) $res" | tr '\n' ' '; echo
W=$(echo "$res" | sed -n 's/^writes: //p')
[[ -n $W && -s $W ]] || exit 0

GO=(); [[ ${APPLY_GO:-0} == 1 ]] && GO=(--go)
cd "${KONTAKT_DIR:-/home/citoviso/rc-briefs/uj-lanc/kontakt}"   # the contact chain's apply.mjs, outside the repo
node apply.mjs "$W" --only disqualify "${GO[@]}" 2>&1 | tail -2
