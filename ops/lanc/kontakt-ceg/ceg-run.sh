#!/usr/bin/env bash
# CEG-RUN — the business-record step of the contact chain (src/scraper/businessRecord.ts: Airbnb's EU-DSA business
# block + the country's company register, GR: ΓΕΜΗ), cron-safe (GR források 2026-12-16, brief gr-inditas/C-gorog-forrasok).
#   1) ceg-match.mts: per country whose lexicon switches a source on (businessRecordSources; CEG_CC overrides) the
#      e-mail-less no_site leads → the business records that prove them, judged by the landed gate → out/run-<cc>-<ts>/writes.jsonl
#   2) the chain's apply.mjs --only data (an EMPTY e-mail field only, source <source>:<record url>); with APPLY_GO=1.
# CIT_DB=dev → the dev DB and the dev console (out-dev/); unset → the live DB (read) and apply's live console — live
# only with the coordinator's permission (§0.3).
# Guards: STOP file out/STOP; one instance (flock); load / memory guard before the match; per source one request at a
# time (Airbnb ≥ 6 s, GEMI ≥ 3 s apart), cached 30 days on the HDD, a 403 / 429 brakes the source for an hour;
# CEG_LIMIT leads per country and run (default 25: ~25 × 15 requests × 6 s ≈ 40 min, inside the 2-hour slot).
#   ops/lanc/crontab.txt (# lanc:kontakt-ceg) — runs from the MAIN tree /home/citoviso/citoviso
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
UJ=/home/citoviso/rc-briefs/uj-lanc
OUT=${CEG_OUT:-$UJ/kontakt-ceg/$([[ ${CIT_DB:-prod} == dev ]] && echo out-dev || echo out)}   # data outside the repo
export CEG_OUT=$OUT
mkdir -p "$OUT"
[[ -f $OUT/STOP ]] && { echo "$(date -Is) STOP"; exit 0; }
exec 9>"$OUT/.run.lock"
flock -n 9 || { echo "$(date -Is) fut már egy példány"; exit 0; }
LOADMAX=${LOADMAX:-60}
MEMMIN_MB=${MEMMIN_MB:-3072}
load=$(cut -d' ' -f1 /proc/loadavg); mem=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
if (( ${load%.*} > LOADMAX )) || (( mem < MEMMIN_MB )); then echo "$(date -Is) terhelés $load / szabad $mem MB — kihagyom"; exit 0; fi

cd "$D/../../.."   # the repo root: ceg-match imports the landed gate and the business-record source
# the countries whose lexicon names a business-record source
CCS=${CEG_CC:-$(node -e 'const fs=require("fs");for(const f of fs.readdirSync("src/countryLexicon"))if(f.endsWith(".json")){const x=JSON.parse(fs.readFileSync("src/countryLexicon/"+f,"utf8"));if((x.businessRecordSources||[]).length)console.log(f.slice(0,2).toUpperCase())}')}
for CC in $CCS; do
  res=$(nice -n 19 timeout 6000 npx tsx "$D/ceg-match.mts" --cc "$CC" --limit "${CEG_LIMIT:-25}" 2>&1 | tail -2)
  echo "$(date -Is) $CC $res" | tr '\n' ' '; echo
  W=$(echo "$res" | sed -n 's/^writes: //p')
  [[ -n $W && -s $W ]] || continue
  GO=(); [[ ${APPLY_GO:-0} == 1 ]] && GO=(--go)
  # on dev the contact chain's dev operator (as kontakt-reg); CEG_APPLY_USER overrides
  US=(); [[ -n ${CEG_APPLY_USER:-} ]] && US=(--user "$CEG_APPLY_USER")
  [[ ${#US[@]} -eq 0 && ${CIT_DB:-prod} == dev ]] && US=(--user magellan)
  ( cd "${KONTAKT_DIR:-$UJ/kontakt}" && node apply.mjs "$W" --only data "${GO[@]}" "${US[@]}" 2>&1 | tail -2 )   # the chain's apply.mjs, outside the repo
done
