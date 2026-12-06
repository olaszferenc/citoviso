#!/usr/bin/env bash
# FORRÁS-RUN — the address-proof step of the contact chain for one slice, cron-safe (HR-A kontakt-kereső citd679e207,
# 2026-12-05). The prod runner proves an address with a web search that prod's IP no longer gets; from this box:
#   1) fast pass (no search): the pages the lead already has + the tourist-board directory entries (jegyzek.py cache,
#      kontakt-tz crawl) judged by the LANDED gate code (forras-igazolo.mts --no-search) → op "source"
#   2) search pass: a few leads with the chain's free engines (exact address) → op "source"
#   3) csere (optional, CSERE_FILE): a NEW address for the coordinator's priority list, only from a page that also shows
#      the lead's phone → op "data" with precheck.replaceEmail
#   4) apply.mjs (the console's own endpoint, emailSource mandatory, the gate judges); LIVE only with APPLY_GO=1.
# Guards: STOP file ($STATE/STOP = ~/rc-briefs/uj-lanc/kontakt-hr-a/STOP — the finders also stop between leads), one instance (flock), load / memory guard.
#
#   the cron line: ops/lanc/crontab.txt (# lanc:kontakt-hr-a), described in src/pipeline/registry.ts
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)                     # the landed scripts (repo ops/lanc/kontakt-hr-a)
UJ=${UJ_LANC:-/home/citoviso/rc-briefs/uj-lanc}
STATE=${KONTAKT_HR_A_STATE:-$UJ/kontakt-hr-a}          # out/, done marks, STOP — outside the repo
OUT=$STATE/out
mkdir -p "$OUT"
[[ -f $STATE/STOP ]] && { echo "$(date -Is) STOP"; exit 0; }
exec 9>"$OUT/.run.lock"
flock -n 9 || { echo "$(date -Is) fut már egy példány"; exit 0; }
SLICE=${SLICE:-A}
COUNTRY=${COUNTRY:-HR}
SESSION=${SESSION:-citd679e207}
LOADMAX=${LOADMAX:-40}
MEMMIN_MB=${MEMMIN_MB:-3072}
FAST_LIMIT=${FAST_LIMIT:-150}
SEARCH_LIMIT=${SEARCH_LIMIT:-10}
load=$(cut -d' ' -f1 /proc/loadavg); mem=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
if (( ${load%.*} > LOADMAX )) || (( mem < MEMMIN_MB )); then echo "$(date -Is) terhelés $load / szabad $mem MB — kihagyom"; exit 0; fi

TS=$(date +%Y%m%d-%H%M%S)
R=$OUT/run-$TS
mkdir -p "$R"
cd "$D/../../.."   # the repo root: the finders import the gate code from src/
F=$D/forras-igazolo.mts
s1=$(nice -n 10 timeout 2400 npx tsx "$F" --country "$COUNTRY" --part "$SLICE" --session "$SESSION" --limit "$FAST_LIMIT" --no-search --out "$R/gyors" 2> "$R/gyors.err" | tail -1 || true)
s2=""
if (( SEARCH_LIMIT > 0 )); then
  s2=$(nice -n 10 timeout 1800 npx tsx "$F" --country "$COUNTRY" --part "$SLICE" --session "$SESSION" --limit "$SEARCH_LIMIT" --out "$R/kereses" 2> "$R/kereses.err" | tail -1 || true)
fi
s3=""
if [[ -n ${CSERE_FILE:-} && -s ${CSERE_FILE:-/nonexistent} ]]; then
  s3=$(nice -n 10 timeout 1800 npx tsx "$D/csere.mts" --file "$CSERE_FILE" --part "$SLICE" --session "$SESSION" --out "$R/csere" 2> "$R/csere.err" | tail -1 || true)
fi
echo "$(date -Is) gyors $s1 · keresés $s2 · csere $s3"

GO=(); [[ ${APPLY_GO:-0} == 1 ]] && GO=(--go)
cd "$UJ/kontakt"
for w in "$R"/gyors/writes.jsonl "$R"/kereses/writes.jsonl; do
  [[ -s $w ]] && node apply.mjs "$w" --only source "${GO[@]}" 2>&1 | tail -2 | head -1
done
[[ -s $R/csere/writes.jsonl ]] && node apply.mjs "$R/csere/writes.jsonl" --only data "${GO[@]}" 2>&1 | tail -2 | head -1
exit 0
