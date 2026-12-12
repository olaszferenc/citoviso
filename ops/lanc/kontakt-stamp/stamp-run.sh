#!/usr/bin/env bash
# STAMP-RUN — the dev-side contact searchers' trace on prod (cit97b73b2b, 2026-12-10): stamp.mts lists the e-mail-less
# held leads the Google pool / the mass search already looked at, the chain's apply.mjs --only searched posts them to the
# console (raw.contactSearchTried). LIVE only with APPLY_GO=1. Guards: STOP file, one instance (flock).
#   ops/lanc/crontab.txt (# lanc:kontakt-stamp) — runs from the MAIN tree /home/citoviso/citoviso
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
OUT=${STAMP_OUT:-/home/citoviso/rc-briefs/uj-lanc/kontakt-stamp/out}
export STAMP_OUT=$OUT
mkdir -p "$OUT"
[[ -f $OUT/STOP ]] && { echo "$(date -Is) STOP"; exit 0; }
exec 9>"$OUT/.run.lock"
flock -n 9 || { echo "$(date -Is) fut már egy példány"; exit 0; }
cd "$D/../../.."
# a failed run (ssh/psql error, timeout under load) is logged, never a silent exit (12-12: 02:41 and 03:41 left no line
# under set -e + pipefail, and the allas-or saw 12 un-stamped rows as stuck); the next hour tries again
if ! res=$(nice -n 15 timeout 600 npx tsx "$D/stamp.mts" 2>&1 | tail -3); then
  echo "$(date -Is) HIBA (a következő óra újra próbálja): $res" | tr '\n' ' '; echo
  exit 0
fi
echo "$(date -Is) $res" | tr '\n' ' '; echo
W=$(echo "$res" | sed -n 's/^writes: //p')
[[ -n $W && -s $W ]] || exit 0
GO=(); [[ ${APPLY_GO:-0} == 1 ]] && GO=(--go)
cd "${KONTAKT_DIR:-/home/citoviso/rc-briefs/uj-lanc/kontakt}"
node apply.mjs "$W" --only searched "${GO[@]}" 2>&1 | tail -2
