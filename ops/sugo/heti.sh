#!/usr/bin/env bash
# Heti súgó-egyeztetés (ADR-XXXX, tulaj 2026-12-06).
#
# The owner's words: „NEM ÉRDEKEL BAZDMEG A SÚGÓ!!!!! Állandóan ezen a Súgón bukik el mindig minden.
# … Miért nem csináljuk azt, hogy hetente egyszer Súgó reconciliation?” — and „igen” to the proposal:
# the guide (KB) stops nothing (no commit, land or deploy gate); once a week a machine run checks the
# whole guide, and whatever drifted is fixed by ONE colleague session in ONE batch. The owner sees
# nothing of it unless he asks.
#
# What it does (dev box, read-only towards prod):
#   1. a throwaway worktree of the freshly fetched origin/main;
#   2. kb-check --coverage   — every label the entries quote still on the surface, anchor↔entry bijection;
#   3. kb-shot --check-committed — the guide images re-captured into a temp dir and compared pixel-wise
#      with the committed ones (the ADR-0432 pass cache skips inputs proven unchanged);
#   4. both green → one log line, done. Drift → a brief under ~/rc-briefs/ and ONE fixing session
#      (~/bin/rc-new.sh, own worktree) that regenerates, fixes the labels, lands and archives itself.
#      While an earlier fixing session is still open (marker younger than 7 days) no second one starts.
#
# Schedule: the dev crontab, Sunday 03:00 (not a production-line run, so not in ops/lanc/crontab.txt):
#   0 3 * * 0 /usr/bin/bash /home/citoviso/citoviso/ops/sugo/heti.sh >> /home/citoviso/.cache/sugo-heti/cron.log 2>&1  # sugo-heti (ADR-XXXX)
# STOP: touch ~/.cache/sugo-heti/STOP   ·   dry run (no session start): SUGO_HETI_DRY=1
# Self-test of the decision logic (no worktree, no browser): ops/sugo/heti.sh --self-test
set -u
export PATH="$HOME/.local/bin:$HOME/bin:/usr/local/bin:/usr/bin:/bin"

MAIN="${SUGO_HETI_MAIN:-$HOME/citoviso}"
STATE="${SUGO_HETI_STATE:-$HOME/.cache/sugo-heti}"
BRIEFS="${SUGO_HETI_BRIEFS:-$HOME/rc-briefs}"
MARKER="$STATE/fixer-active"
MARKER_MAX_DAYS=7

say() { echo "$(date '+%F %T') [sugo-heti] $*"; }

# decide <kbcheck_rc> <kbshot_rc> <kbshot_fresh_line_seen 0|1> <marker_age_days|-1>
#   → prints one of: green | fix | fix-busy | broken
decide() {
  local kc="$1" ks="$2" fresh="$3" age="$4" drift=0
  [ "$kc" -ne 0 ] && drift=1
  if [ "$ks" -ne 0 ] || [ "$fresh" -ne 1 ]; then drift=1; fi
  if [ "$drift" -eq 0 ]; then echo green; return; fi
  if [ "$age" -ge 0 ] && [ "$age" -lt "$MARKER_MAX_DAYS" ]; then echo fix-busy; return; fi
  echo fix
}

if [ "${1:-}" = "--self-test" ]; then
  bad=0
  t() { local got; got="$(decide "$1" "$2" "$3" "$4")"; if [ "$got" = "$5" ]; then echo "  ok   $*"; else echo "  FAIL $* → $got"; bad=1; fi; }
  t 0 0 1 -1 green
  t 1 0 1 -1 fix        # label drift alone
  t 0 1 1 -1 fix        # stale image alone
  t 0 0 0 -1 fix        # rc 0 without the producer's "fresh" line = not measured = fix
  t 1 1 1 3  fix-busy   # an earlier fixer still open
  t 1 1 1 8  fix        # a stale marker does not block for ever
  t 0 0 1 3  green      # green ignores the marker
  [ "$bad" -eq 0 ] && echo "✅ sugo-heti önteszt: a döntés helyes" || { echo "⛔ sugo-heti önteszt bukott"; exit 1; }
  exit 0
fi

mkdir -p "$STATE"
[ -f "$STATE/STOP" ] && { say "STOP-fájl ($STATE/STOP) — kihagyva"; exit 0; }
exec 9>"$STATE/lock"
flock -n 9 || { say "egy másik futás még tart — kihagyva"; exit 0; }

cd "$MAIN" || { say "⛔ nincs fő fa: $MAIN"; exit 1; }
git fetch -q origin || { say "⛔ git fetch sikertelen"; exit 1; }
SHA="$(git rev-parse origin/main)"
WT="$(mktemp -d "$STATE/wt-XXXX")"
git worktree add -q --detach "$WT" "$SHA" || { say "⛔ worktree létrehozás sikertelen"; rmdir "$WT" 2>/dev/null; exit 1; }
cleanup() { git -C "$MAIN" worktree remove -f "$WT" >/dev/null 2>&1 || rm -rf "$WT"; }
trap cleanup EXIT
# node_modules is gitignored; the main tree's copy (playwright/sharp). The .env is read from the cwd (= MAIN).
ln -s "$MAIN/node_modules" "$WT/node_modules"

DAY="$(date +%Y%m%d)"
LOG_KC="$STATE/$DAY-kb-check.log"
LOG_KS="$STATE/$DAY-kb-shot.log"
say "kör indul — origin/main $SHA"
nice -n 19 ionice -c3 npx tsx "$WT/scripts/kb-check.mts" --coverage >"$LOG_KC" 2>&1
KC=$?
nice -n 19 ionice -c3 npx tsx "$WT/scripts/kb-shot.mts" --check-committed >"$LOG_KS" 2>&1
KS=$?
FRESH=0; grep -q 'mind a [0-9]* commitolt súgó-kép friss' "$LOG_KS" && FRESH=1

AGE=-1
[ -f "$MARKER" ] && AGE=$(( ( $(date +%s) - $(stat -c %Y "$MARKER") ) / 86400 ))
VERDICT="$(decide "$KC" "$KS" "$FRESH" "$AGE")"
say "kb-check rc=$KC · kb-shot rc=$KS friss=$FRESH · döntés: $VERDICT"

case "$VERDICT" in
  green) exit 0 ;;
  fix-busy) say "az előző javító session még nyitott ($AGE napos jelölő: $MARKER) — új nem indul, a következő kör újra mér"; exit 0 ;;
esac

BRIEF="$BRIEFS/sugo-heti-javitas-$DAY.md"
{
  cat <<EOF
# Heti súgó-egyeztetés — javítás egy csomagban ($(date +%F))

Önálló kolléga-session vagy (ADR-XXXX, tulaj 2026-12-06: a súgó semmit nem állít meg; hetente egyszer gépi kör, az eltérést egy kolléga egy csomagban javítja). A heti kör az \`origin/main\` $SHA állapotán eltérést talált. A tulajnak NEM jelzel semmit, és nem kérdezel tőle.

## Feladat
1. A saját munkafádban: \`git fetch && git rebase origin/main\`.
2. **Feliratok:** \`npx tsx scripts/kb-check.mts --coverage\` — minden leletet javíts a \`kb/entries/\` cikkekben a felület MAI feliratára (a felületet nem írod át a súgó kedvéért). Hiányzó horgonyhoz rövid, valós cikk.
3. **Képek:** \`npx tsx scripts/kb-shot.mts\` — újragyártja a képeket a fában; a gyártó ép-őre (üres/csonka kép) zöld legyen, a képeket egyszer nézd meg.
4. Az ítélet-igényű részhez futtathatod a \`tudasbazis-or\` agentet a változott cikkekre; a FLAG-et javítod, nem viszed tovább.
5. Commit tételes fájllistával (soha \`git add .\`), majd \`bash scripts/land.sh\` → „IGAZOLTAN FENT”. Élesre nem írsz; a fordítást Bábel hozza (a deploy GATE 5 jegyet ír neki).
6. Zárás: \`rm -f $MARKER\`, a landolt SHA egy sorban a CIT-koordinátornak (ha van élő), utána retire-kérés + felhő-archiválás (lásd a memória „Kész SUB magát archiválja” sorát) — a session ne maradjon a listában.

## A heti kör kimenete
### kb-check --coverage (rc=$KC)
\`\`\`
EOF
  tail -n 60 "$LOG_KC"
  printf '```\n### kb-shot --check-committed (rc=%s)\n```\n' "$KS"
  tail -n 60 "$LOG_KS"
  printf '```\nTeljes naplók: %s · %s\n' "$LOG_KC" "$LOG_KS"
} >"$BRIEF"
say "brief: $BRIEF"

if [ -n "${SUGO_HETI_DRY:-}" ]; then say "SUGO_HETI_DRY — session nem indul"; exit 0; fi
if "$HOME/bin/rc-new.sh" --brief "$BRIEF" "Súgó-egyeztetés $(date +%m-%d)"; then
  touch "$MARKER"
  say "javító session elindítva"
else
  say "⛔ rc-new.sh bukott (rc=$?) — a következő heti kör újra próbálja"
  exit 1
fi
