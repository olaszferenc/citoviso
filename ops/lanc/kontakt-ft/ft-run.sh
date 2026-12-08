#!/usr/bin/env bash
# FT-RUN — the national host-directory step of the contact chain (falusiturizmus.eu, HU), cron-safe (cit97b73b2b,
# címzett-koordinátor 12-07: blind 25 proven / 0 wrong of 36 candidates).
#   1) ft-match.mts: the directory index (cached 7 days, network only) against the e-mail-less leads, judged by the
#      landed gate → out/run-<ts>/writes.jsonl
#   2) the chain's apply.mjs --only data (an EMPTY e-mail field only, source falusiturizmus:<card>); LIVE only with
#      APPLY_GO=1 (coordinator's permission, §0.3).
# Guards: STOP file out/STOP; one instance (flock); load / memory guard before the match.
#   ops/lanc/crontab.txt (# lanc:kontakt-ft) — runs from the MAIN tree /home/citoviso/citoviso
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
OUT=${FT_OUT:-/home/citoviso/rc-briefs/uj-lanc/kontakt-ft/out}   # the data lives outside the repo
export FT_OUT=$OUT
mkdir -p "$OUT"
[[ -f $OUT/STOP ]] && { echo "$(date -Is) STOP"; exit 0; }
exec 9>"$OUT/.run.lock"
flock -n 9 || { echo "$(date -Is) fut már egy példány"; exit 0; }
LOADMAX=${LOADMAX:-60}
MEMMIN_MB=${MEMMIN_MB:-3072}
load=$(cut -d' ' -f1 /proc/loadavg); mem=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
if (( ${load%.*} > LOADMAX )) || (( mem < MEMMIN_MB )); then echo "$(date -Is) terhelés $load / szabad $mem MB — kihagyom"; exit 0; fi

cd "$D/../../.."   # the repo root: ft-match imports the landed gate (src/scraper/contactEvidence.ts)
res=$(nice -n 19 timeout 3000 npx tsx "$D/ft-match.mts" ${FT_LIMIT:+--limit "$FT_LIMIT"} 2>&1 | tail -2)
echo "$(date -Is) $res" | tr '\n' ' '; echo
W=$(echo "$res" | sed -n 's/^writes: //p')
[[ -n $W && -s $W ]] || exit 0

GO=(); [[ ${APPLY_GO:-0} == 1 ]] && GO=(--go)
cd "${KONTAKT_DIR:-/home/citoviso/rc-briefs/uj-lanc/kontakt}"   # the contact chain's apply.mjs, outside the repo
node apply.mjs "$W" --only data "${GO[@]}" 2>&1 | tail -2
