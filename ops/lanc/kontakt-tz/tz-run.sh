#!/usr/bin/env bash
# TZ-RUN — the tourist-board source step of the contact chain, cron-safe (HR-B kontakt-kereső 2026-12-05).
#   1) keeps the crawl going: starts tz-crawl.mjs in the background when none runs (hosts not crawled within 14 days)
#   2) matches the index against this session's slice (tz-match.mts, the landed gate) → out/run-<ts>/writes.jsonl
#   3) applies it through the chain's apply.mjs: op "source" (proof of an address already on the lead) and op "data"
#      (an e-mail-less lead's address, source tz:<url>); LIVE only with APPLY_GO=1 (coordinator's permission, §0.3).
# Guards: STOP file out/STOP; one instance (flock); load / memory guard (LOADMAX, MEMMIN_MB) before the match. The crawl
# is network only (~0 % CPU, nice 10): it waits on memory, not on load (CRAWL_LOADMAX, default off).
#
#   ops/lanc/crontab.txt (# lanc:kontakt-tz, # lanc:kontakt-tz-a) — runs from the MAIN tree /home/citoviso/citoviso
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
OUT=${TZ_OUT:-/home/citoviso/rc-briefs/uj-lanc/kontakt-tz/out}   # the data lives outside the repo
export TZ_OUT=$OUT
mkdir -p "$OUT"
[[ -f $OUT/STOP ]] && { echo "$(date -Is) STOP"; exit 0; }
SLICE=${SLICE:-B}
PASS=${PASS:-both}   # supply ON again 12-06 17:15: blind 35 unseen (B 14 + A 21, dry) = 35 good / 0 weak / 0 bad, after: name in the title as a whole word, prefix only with the street, the gate's verdict from any evidence
# the areas whose blind sample passed: a new address goes live only for their leads, any other area's hit is only
# collected into out/minta.jsonl for its blind sample (coordinator 12-07: per county ≥20 unseen, 0 bad). Keep in step
# with the TZ source's areas in src/pipeline/registry.ts (one commit, futószalag-doktrína).
export SUPPLY_AREAS=${SUPPLY_AREAS:-terulet-hr-17,terulet-hr-19}
SESSION=${SESSION:-cita974f8ee}   # the foglalas.jsonl reservations are made in this name (HR-A: citd679e207)
exec 9>"$OUT/.run-$SLICE.lock"
flock -n 9 || { echo "$(date -Is) fut már egy $SLICE-példány"; exit 0; }
LOADMAX=${LOADMAX:-48}   # one single-threaded match at nice 19; the box sits at 30–60 most of the day (load-5min.log 12-05)
MEMMIN_MB=${MEMMIN_MB:-3072}

# 0) the crawl order: the towns of the leads waiting for a proven address first (tz-prio.py → out/prio-towns.txt)
python3 "$D/tz-prio.py" || true
# 1) the crawl (own lock: a host list walk takes hours)
if ! pgrep -u "$(id -u)" -f "node tz-crawl.mjs" >/dev/null; then
  (cd "$D" && LOADMAX=${CRAWL_LOADMAX:-999} MEMMIN_MB=$MEMMIN_MB setsid nohup nice -n 10 node tz-crawl.mjs --par 8 --pages 1500 >> "$OUT/crawl.log" 2>&1 < /dev/null &)
  echo "$(date -Is) bejárás indítva"
fi

# 2) the match, only when the box has room
load=$(cut -d' ' -f1 /proc/loadavg); mem=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
if (( ${load%.*} > LOADMAX )) || (( mem < MEMMIN_MB )); then echo "$(date -Is) terhelés $load / szabad $mem MB — kihagyom"; exit 0; fi
cd "$D/../../.."   # the repo root: tz-match imports the landed gate (src/scraper/contactEvidence.ts)
res=$(nice -n 19 npx tsx "$D/tz-match.mts" --slice "$SLICE" --session "$SESSION" --pass "$PASS" 2>&1 | tail -3)
echo "$(date -Is) $res" | tr '\n' ' '; echo
W=$(echo "$res" | sed -n 's/^writes: //p')
[[ -n $W && -s $W ]] || exit 0

# 3) apply (dry unless APPLY_GO=1)
GO=(); [[ ${APPLY_GO:-0} == 1 ]] && GO=(--go)
cd "${KONTAKT_DIR:-/home/citoviso/rc-briefs/uj-lanc/kontakt}"   # the contact chain's apply.mjs (cit97b73b2b), still outside the repo
for op in source data; do
  node apply.mjs "$W" --only "$op" "${GO[@]}" 2>&1 | tail -2
done
