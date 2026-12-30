#!/usr/bin/env bash
# ÉLES MENTÉS — a dev gép LEHÚZZA az élest (ADR-0085).
#
# MIÉRT PULL, nem push: ha az éles gépet feltörik vagy a lemez elszáll, a mentés
# ne legyen elérhető ONNAN. Az éles nem tud a mentésekhez nyúlni; a dev gépnek van
# SSH-kulcsa az élesre, fordítva nincs. Egy zsarolóvírus így nem viszi a másolatot.
#
# MIÉRT KELL EGYÁLTALÁN (2026-08-30-i mérés): a gépen NULLA ütemezett mentés volt.
# Az egyetlen dump akkor készült, ha épp futott egy migráció (deploy-prod.sh GATE 3)
# — vagyis egy nyugodt hónapban EGY SEM. Az utolsó 4 napos volt, közben 419 lead,
# az élő tenant és a bizonylatok mind egyetlen lemezen álltak.
#
# A MENTÉS ELLENŐRZI MAGÁT. Egy néma, csonka mentés rosszabb a semminél, mert
# biztonságérzetet ad: ezért minden futás VISSZA IS ÁLLÍTJA a dumpot egy eldobható
# adatbázisba, és soronként összeveti az élessel. Ami nem egyezik, az hangosan bukik.
#
#   bash scripts/backup-pull.sh            # mentés + ellenőrzés
#   bash scripts/backup-pull.sh --verify-only <könyvtár>   # egy meglévő mentés újraellenőrzése
#
# Csak OLVAS az élesről (pg_dump + rsync) — élesi írást soha nem végez (CLAUDE.md §0.4).
set -euo pipefail

HOST=77.216.131.165
KEY="$HOME/.ssh/citoviso_hetzner"
# ServerAlive: a 20–50G-s sites/ átvitel órákig tart; egy néma NAT/útvonal-szakadást az
# ssh enélkül sosem vesz észre, csak a systemd időkorlátja (lent, RSYNC_*).
SSH_OPTS="-i $KEY -o ConnectTimeout=20 -o BatchMode=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=10"
SSH="ssh $SSH_OPTS root@$HOST"
REMOTE_DB=citoviso
REMOTE_APP=/opt/citoviso/app
ROOT="$HOME/backups/citoviso"
DAILY="$ROOT/daily"
MONTHLY="$ROOT/monthly"
KEEP_DAILY=14
KEEP_MONTHLY=12
# A dev gépi Postgres, ahova az ellenőrző visszaállítás megy (a fő fa embedded példánya).
PGH=/tmp
PGP=5433
PGU=postgres
VERIFY_DB=citoviso_restore_check
# ⚠️ A tábla-lista SZÁRMAZTATOTT, nem kézzel karbantartott: az élesen ténylegesen
# létező public táblákból jön. Kézi listával az első futás elhasalt, mert a dev
# előrébb járt (a tenant_message még nem volt kint) — és egy kézi lista a fordított
# esetben NÉMÁN kihagyna egy új, sosem mentett táblát. A hatókör legyen származtatott,
# ne felsorolt (feedback_guard_scope_is_the_doctrine).
TABLES=()

# A visszaállítás-ellenőrző KÖZÖS a dev-mentéssel (scripts/backup-dev.sh) — egy
# külön megírt második ellenőrző idővel elcsúszna ettől, és pont akkor mondana
# zöldet, amikor számít.
REQUIRE_SITES=1
SOURCE_LABEL="élesen"
# shellcheck source=scripts/lib/backup-verify.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib/backup-verify.sh"

if [ "${1:-}" = "--verify-only" ]; then
  [ -n "${2:-}" ] || fail "használat: --verify-only <mentés-könyvtár>"
  verify_dir "$2"
  exit 0
fi

TS="$(date +%Y%m%d-%H%M%S)"
DAY="$(date +%Y-%m-%d)"
DEST="$DAILY/$DAY"
mkdir -p "$DAILY" "$MONTHLY"
# A mentés ÉRZÉKENY (bizonylat, személyes adat, .env-titkok) — csak a tulajnak.
chmod 700 "$ROOT" "$DAILY" "$MONTHLY"

echo "── mentés → $DEST"
TMP="$DEST.reszleges-$TS"
# ── FÉLKÉSZ MARADVÁNYOK — a futás ELEJÉN (2026-12-30) ────────────────────────────
# Mérve 2026-12-15..12-30: a sites/ (53G) átvitele minden éjjel félbeszakadt, és a
# félkész-takarítás a szkript VÉGÉN volt — bukásnál sosem futott. 16 félkész
# gyűlt fel (egyenként 20–44G), 12-30 03:08-kor megtelt a /mnt/hdd, és vele minden
# Claude-session megállt (a ~/.cache/claude-tmp is ott van). Ezért:
#   · a LEGÚJABB félkész a mai futás kiindulópontja: átnevezzük a mai TMP-re, és az
#     rsync ott folytatja, ahol tegnap abbamaradt (a már átjött fájlokat nem hozza újra);
#   · minden más félkész törlődik, MIELŐTT bármi új hely foglalódna.
# Egy félkész sosem OK-jelű, és a --link-dest csak OK-jelűre mutat (lent), így
# ezek törlése kész mentést nem érint.
mapfile -t PARTIALS < <(ls -1d "$DAILY"/*.reszleges-* 2>/dev/null | sort)
RESUME=""
if [ "${#PARTIALS[@]}" -gt 0 ]; then
  RESUME="${PARTIALS[-1]}"
  for p in "${PARTIALS[@]}"; do
    [ "$p" = "$RESUME" ] && continue
    echo "   régi félkész törölve: $p"
    rm -rf -- "$p"
  done
  if [ -d "$RESUME/sites" ]; then
    echo "   folytatás a legutóbbi félkészből: $RESUME"
    mv -- "$RESUME" "$TMP"
  else
    echo "   a legutóbbi félkészben nincs sites/ — törölve: $RESUME"
    rm -rf -- "$RESUME"
  fi
fi
mkdir -p "$TMP"
# Rétegzett védelem: a szülő 700, de maga a mentés-könyvtár is az legyen — bizonylat,
# személyes adat és .env-titkok vannak benne.
chmod 700 "$TMP"
# Részleges könyvtárba dolgozunk, és CSAK sikeres ellenőrzés után nevezzük át:
# egy megszakadt futás így sosem tűnik kész mentésnek.

echo "── éles sor-manifeszt (a tábla-lista az ÉLESBŐL jön)…"
# EGY kör: minden public tábla neve + sorszáma. Egyetlen SSH-hívás, nem táblánként
# egy — és a lista sosem csúszhat el attól, ami valóban odakint van.
# Pontos (nem becsült) sorszám táblánként, dinamikusan összerakott UNION-nal, EGY
# lekérdezésben — így nem nyitunk 50 SSH-kapcsolatot.
COUNT_SQL="$($SSH "sudo -u citoviso psql -d $REMOTE_DB -t -A -c \"
  SELECT string_agg(format('SELECT %L::text AS t, count(*)::text AS n FROM %I', tablename, tablename), ' UNION ALL ')
  FROM pg_tables WHERE schemaname='public'\"" </dev/null 2>/dev/null | tr -d '\r')"
[ -n "$COUNT_SQL" ] || fail "nem sikerült kiolvasni az éles tábla-listát"
# ⚠️ Elválasztó: CSŐ, nem tabulátor. A -F'\t' az SSH kettős idézésén át literális
# „\t" karakterpárként érkezett meg, és az egész sor egyetlen mezővé olvadt (az első
# futáson minden tábla „HIBA"-ként bukott). Táblanév és szám nem tartalmaz csövet.
# The counts are NOT taken here: they come from the SAME snapshot as the pg_dump
# (see below). Measured 2026-12-30: counted here, then dumped minutes later, a
# live DELETE in between (town_photo_set 1424 → 1422) failed a perfectly good backup.

# ── sites/: kiindulópont + HELYŐR (a pg_dump ELŐTT, hogy bukáskor semmi ne foglaljon) ──
# A változatlan fájlok HARDLINKEK a legutóbbi kész napi mentésre (--link-dest).
# Mérve 2026-10-22: a sites/ 2,0G volt, és ennek ~99%-a (a _outreach-shots fotói)
# napról napra változatlan — teljes másolattal 14 nap ≈ 28G ment el ugyanarra.
# Csak OK-jelű (ellenőrzött) mentésre linkelünk; az rsync sosem ír meglévő fájlba
# (új fájlt ír és átnevez), így a régi mentés tartalma nem változhat meg.
LINK_ARGS=()
# (Sima for-ciklus, nem `| while … &&` — a pipefail + set -e mellett az utolsó
# hamis feltétel a ciklus kilépési kódja lenne, és a szkript némán megállna.)
PREV=""
for d in "$DAILY"/*/; do
  case "$d" in *.reszleges-*) continue ;; esac
  if [ -f "$d/OK" ] && [ -d "$d/sites" ]; then PREV="${d%/}"; fi
done
if [ -n "$PREV" ]; then
  LINK_ARGS=(--link-dest="$PREV/sites/")
  echo "── sites/ kiindulópont: változatlan fájlok hardlinkkel: $PREV"
fi
# Az éles oldali rsync a legalacsonyabb CPU- és I/O-prioritáson fut: a mentés ne
# vegye el a gépet a konzoltól, a publikus oldaltól és az időzítőktől.
RSYNC_BASE=(-a --delete --partial --timeout=900
  --rsync-path="nice -n 19 ionice -c3 rsync"
  -e "ssh $SSH_OPTS")
# HELYŐR: pontosan annyi hely kell, amennyit az rsync ÁT FOG HOZNI (a próbafutás
# a --link-dest-et és a folytatott félkészt is beszámítja), + a dump + tartalék.
# Ha nincs meg, NEM indul — egy félúton megtelt lemez az egész gépet megállítja.
RESERVE_GB="${BACKUP_RESERVE_GB:-40}"
echo "── helyőr: mennyi jönne át (rsync próbafutás)…"
NEED_SITES="$(rsync "${RSYNC_BASE[@]}" "${LINK_ARGS[@]}" -n --stats \
  "root@$HOST:$REMOTE_APP/sites/" "$TMP/sites/" 2>/dev/null \
  | awk -F': ' '/^Total transferred file size/ {gsub(/[^0-9]/,"",$2); print $2}')" \
  || fail "a helyőr próbafutása nem ment le (az élest nem érem el?)"
[ -n "$NEED_SITES" ] || fail "a helyőr nem tudta megmérni az átviendő méretet"
NEED_DB="$($SSH "sudo -u citoviso psql -d $REMOTE_DB -t -A -c 'select pg_database_size(current_database())'" </dev/null 2>/dev/null | tr -dc 0-9)"
NEED_DB="${NEED_DB:-0}"
FREE="$(df -B1 --output=avail "$DAILY" | tail -1 | tr -dc 0-9)"
NEED=$(( NEED_SITES + NEED_DB + RESERVE_GB * 1024 * 1024 * 1024 ))
gb() { awk -v b="$1" 'BEGIN{printf "%.1fG", b/1073741824}'; }
echo "   átjön $(gb "$NEED_SITES") (sites/) + legfeljebb $(gb "$NEED_DB") (DB) + $RESERVE_GB G tartalék — szabad $(gb "$FREE")"
[ "$FREE" -ge "$NEED" ] || fail "KEVÉS A HELY a mentés-lemezen: kell $(gb "$NEED"), szabad $(gb "$FREE") — nem indítom (a lemez a Claude-sessionök tmp-je is)"

echo "── pg_dump + sor-manifeszt EGY snapshotból (custom formátum, tömörítve)…"
# One remote session holds a REPEATABLE READ transaction and exports its snapshot;
# the row counts and pg_dump --snapshot both read exactly that state, so the
# restore check compares like with like. Read-only on prod (no file is written
# there). Counts go to stderr with a CNT| prefix, the dump to stdout.
SNAP_SCRIPT="$(printf 'DB=%q\nCOUNT_SQL=%q\n' "$REMOTE_DB" "$COUNT_SQL"; cat <<'REMOTE'
set -euo pipefail
coproc HOLD { sudo -u citoviso psql -d "$DB" -X -q -t -A; }
echo "BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT pg_export_snapshot();" >&"${HOLD[1]}"
read -r -t 60 SNAP <&"${HOLD[0]}" || true
[ -n "$SNAP" ] || { echo "no snapshot" >&2; exit 3; }
sudo -u citoviso psql -d "$DB" -X -q -t -A -F'|' <<SQL | sed '/^[[:space:]]*$/d; s/^/CNT|/' >&2
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET TRANSACTION SNAPSHOT '$SNAP';
$COUNT_SQL ORDER BY 1;
COMMIT;
SQL
sudo -u citoviso pg_dump -Fc -Z6 --snapshot="$SNAP" -d "$DB"
echo "COMMIT;" >&"${HOLD[1]}"
exec {HOLD[1]}>&-
wait
REMOTE
)"
$SSH "bash -c $(printf %q "$SNAP_SCRIPT")" </dev/null > "$TMP/db.dump" 2> "$TMP/dump.err" \
  || { sed 's/^CNT|.*//' "$TMP/dump.err" | sed '/^$/d' | tail -5 >&2; fail "a pg_dump nem futott le"; }
sed -n 's/^CNT|//p' "$TMP/dump.err" > "$TMP/counts.tsv"
rm -f "$TMP/dump.err"
[ -s "$TMP/counts.tsv" ] || fail "üres a sor-manifeszt"
mapfile -t TABLES < <(cut -d"|" -f1 "$TMP/counts.tsv")
echo "   ${#TABLES[@]} tábla, összesen $(awk -F'|' '{s+=$2} END{print s}' "$TMP/counts.tsv") sor (a dump snapshotjából)"
[ -s "$TMP/db.dump" ] || fail "a dump ÜRES"
# Ellenőrzőösszeg a KIÍRÁSKOR. Mérve 2026-09-09: a pg_restore egy 95%-ra CSONKOLT
# archívumra is exit 0-t ad, a visszaállítás lefut és a sorszámok is egyeznek —
# vagyis a lenti visszaállítás-próba a csonkolást elvileg nem fogja meg.
( cd "$TMP" && sha256sum db.dump > db.dump.sha256 )

echo "── sites/ fa (bizonylat-képek, tenant-fotók)…"
# Újrapróba: egy megszakadt kapcsolat után a következő kör a már átjött (és a
# --partial miatt a félig átjött) fájlokat nem hozza újra.
RSYNC_TRIES="${BACKUP_RSYNC_TRIES:-4}"
ok=""
for i in $(seq 1 "$RSYNC_TRIES"); do
  rc=0
  rsync "${RSYNC_BASE[@]}" "${LINK_ARGS[@]}" "root@$HOST:$REMOTE_APP/sites/" "$TMP/sites/" || rc=$?
  if [ "$rc" = 0 ]; then ok=1; break; fi
  # 23/24 = egyes fájlok eltűntek/nem olvashatók átvitel közben (élő fa) — a többi
  # rendben átjött; a mentés-ellenőrző a sites/ meglétét külön is nézi.
  if [ "$rc" = 24 ]; then ok=1; break; fi
  echo "   rsync kilépési kód $rc — $i/$RSYNC_TRIES. próba után újra 60 mp múlva…"
  sleep 60
done
[ -n "$ok" ] || fail "a sites/ nem jött át ($RSYNC_TRIES próba után sem)"

echo "── .env (a visszaállításhoz kell; 600-as jogosultsággal)…"
$SSH "cat $REMOTE_APP/.env" </dev/null > "$TMP/env.txt" 2>/dev/null || true
chmod 600 "$TMP/env.txt" 2>/dev/null || true

# Mi futott élesen — enélkül a visszaállítás nem tudja, melyik kódra állítson vissza.
$SSH "git -C $REMOTE_APP rev-parse HEAD; cat /opt/citoviso/DEPLOYED 2>/dev/null" </dev/null \
  > "$TMP/deployed.txt" 2>/dev/null || true

echo "── ellenőrzés (visszaállítás eldobható adatbázisba)…"
verify_dir "$TMP"

rm -rf "$DEST"
mv "$TMP" "$DEST"
date -Is > "$DEST/OK"

# Havi archív: a hónap első sikeres mentése megmarad hosszú távra (a megőrzési
# kötelezettség évekről szól, a napi rotáció két hétről).
MON="$(date +%Y-%m)"
if [ ! -d "$MONTHLY/$MON" ]; then
  # Hardlink-másolat (cp -l): a havi mentés ugyanazokat a fájlokat tartja életben,
  # nem foglal második helyet. Biztonságos, mert egy kész mentés fájljait semmi nem
  # írja felül helyben — a rotáció csak a napi könyvtár-bejegyzést törli.
  cp -al "$DEST" "$MONTHLY/$MON"
  echo "── havi archív létrehozva: $MONTHLY/$MON"
fi

# Rotáció — CSAK sikeres mentés után fut. Így egy bukott futás sosem törli a
# legutolsó jó mentést („a hiba ne egye meg a bizonyítékot").
ls -1d "$DAILY"/*/ 2>/dev/null | sort | head -n -"$KEEP_DAILY" | xargs -r rm -rf
ls -1d "$MONTHLY"/*/ 2>/dev/null | sort | head -n -"$KEEP_MONTHLY" | xargs -r rm -rf
# Félbeszakadt futások maradványai: a futás elején a legújabb kivételével már
# törlődtek, és az is a mai mentés része lett — itt már egy sem maradhat.
find "$DAILY" -maxdepth 1 -name '*.reszleges-*' -exec rm -rf {} + 2>/dev/null || true

grn "✅ MENTÉS KÉSZ: $DEST  ($(du -sh "$DEST" | cut -f1))"
echo "   napi: $(ls -1d "$DAILY"/*/ 2>/dev/null | wc -l) db · havi: $(ls -1d "$MONTHLY"/*/ 2>/dev/null | wc -l) db"
