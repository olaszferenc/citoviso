#!/usr/bin/env bash
# REG-RUN — the country lodging-register step of the contact chain (src/scraper/lodgingRegister.ts; PT: RNAL), cron-safe
# (PT alap 2026-12-16, brief pt-inditas/A-portugal-alap step 3).
#   1) reg-match.mts: per register country (REG_CC, default every country with a register adapter) the e-mail-less
#      leads → the register record (the id the lead's own listing prints, raw.registerIds; name/place only as fallback),
#      judged by the landed gate → out/run-<ts>/writes.jsonl
#   0) reg-pages.mts (12-18): the lead's own Booking page read on this box with the live reader's identity gate (nothing
#      written to a DB), ≤ REG_PAGES pages a run (default 40) → out/pages/*.jsonl; reg-match ties by the licence number it printed
#   2) the chain's apply.mjs --only data (an EMPTY e-mail field only, source <register>:<record url>); with APPLY_GO=1.
# CIT_DB=dev → the dev DB and the dev console (out-dev/); unset → the live DB (read) and apply's live console — live
# only with the coordinator's permission (§0.3).
# Guards: STOP file out/STOP; one instance (flock); load / memory guard before the match; the register itself ≤ 1
# request / s, cached 30 days, a 403 / 429 brakes it for an hour (lodgingRegister.ts RegisterFetcher).
#   ops/lanc/crontab.txt (# lanc:kontakt-reg) — runs from the MAIN tree /home/citoviso/citoviso
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
UJ=/home/citoviso/rc-briefs/uj-lanc
OUT=${REG_OUT:-$UJ/kontakt-reg/$([[ ${CIT_DB:-prod} == dev ]] && echo out-dev || echo out)}   # data outside the repo
export REG_OUT=$OUT
mkdir -p "$OUT"
[[ -f $OUT/STOP ]] && { echo "$(date -Is) STOP"; exit 0; }
exec 9>"$OUT/.run.lock"
flock -n 9 || { echo "$(date -Is) fut már egy példány"; exit 0; }
LOADMAX=${LOADMAX:-60}
MEMMIN_MB=${MEMMIN_MB:-3072}
load=$(cut -d' ' -f1 /proc/loadavg); mem=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
if (( ${load%.*} > LOADMAX )) || (( mem < MEMMIN_MB )); then echo "$(date -Is) terhelés $load / szabad $mem MB — kihagyom"; exit 0; fi

cd "$D/../../.."   # the repo root: reg-match imports the landed gate and the register source
for CC in ${REG_CC:-PT}; do
  if (( ${REG_PAGES:-40} > 0 )); then
    pg=$(nice -n 19 timeout 1500 npx tsx "$D/reg-pages.mts" --cc "$CC" --limit "${REG_PAGES:-40}" --budget-min 20 2>&1 | tail -1)
    echo "$(date -Is) $CC oldalak: $pg"
  fi
  res=$(nice -n 19 timeout 3000 npx tsx "$D/reg-match.mts" --cc "$CC" ${REG_LIMIT:+--limit "$REG_LIMIT"} 2>&1 | tail -2)
  echo "$(date -Is) $CC $res" | tr '\n' ' '; echo
  W=$(echo "$res" | sed -n 's/^writes: //p')
  [[ -n $W && -s $W ]] || continue
  GO=(); [[ ${APPLY_GO:-0} == 1 ]] && GO=(--go)
  # the console user apply logs in as: its default (neo) has no dev login on this box — on dev the contact chain's
  # dev operator (magellan-dev-operator.txt, as the GR dev-próba ran); REG_APPLY_USER overrides
  US=(); [[ -n ${REG_APPLY_USER:-} ]] && US=(--user "$REG_APPLY_USER")
  [[ ${#US[@]} -eq 0 && ${CIT_DB:-prod} == dev ]] && US=(--user magellan)
  ( cd "${KONTAKT_DIR:-$UJ/kontakt}" && node apply.mjs "$W" --only data "${GO[@]}" "${US[@]}" 2>&1 | tail -2 )   # the chain's apply.mjs, outside the repo
done
