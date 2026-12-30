#!/usr/bin/env bash
# deploy-prod — ADR-0053: production runs a NAMED COMMIT, never a file collage.
#
#   bash scripts/deploy-prod.sh <commit-ish>        # dry-run: gates + diff plan only
#   bash scripts/deploy-prod.sh --kb-shot-gate <commit-ish> [--full-kb-shots]   # guide images alone (NOT a deploy gate, ADR-0594)
#   bash scripts/deploy-prod.sh --mock-render-gate <commit-ish>   # GATE 1d alone: 18 mocks, 3 templates
#   bash scripts/deploy-prod.sh <commit-ish> --go   # deploy (owner's scoped permission!)
#
# Doctrine (CLAUDE.md §0): a deploy needs the owner's explicit, current-turn permission
# for THIS one operation. The script enforces the rest mechanically:
#   GATE 1  only a commit already ON origin/main may deploy (land first);
#   GATE 2  diff-before-deploy: the exact prod-version → target diff is printed;
#   GATE 3  pending migrations trigger a pg_dump before applying;
#   GATE 4  a deploy NEVER waits for running work and NEVER loses it (ADR-0497, tulaj 2026-11-26):
#           long jobs run in the separate worker (citoviso-worker); the deploy only SIGNALS
#           (marker before the code swap), and AFTER the restart it VERIFIES that the worker is
#           alive and the interrupted work was taken over (or still finishing its step) — else red;
#           EVERY job kind (ADR-0513: scrape, scout, mock generation, text rewrite — src/worker/kinds.ts);
#   GATE 7  a gép beállítása (deploy/host/files → /, apply.sh, verify.sh): memória-plafon,
#           hang → pánik → újraindulás, soft watchdog, sar-történet; telepítve ÉS érvényben mérve;
#   GATE 6  systemd-időzítők: a cél-commit deploy/systemd/targets.json-jának MINDEN prod
#           időzítője telepítve (éles alakra renderelve), engedélyezve ÉS futva — visszamérve;
#           élesen futó, nem-deklarált időzítő is bukás. Nincs kapcsoló, ami átugorja.
#   Súgó (KB): NEM kapu (ADR-0594, tulaj 2026-12-06) — a deploy legfeljebb egy sorban jelzi, hány
#           súgó-releváns fájl változott; a képeket és a feliratokat a heti gépi kör egyezteti (ops/sugo/heti.sh).
#   GATE 5  a fordítás-frissesség az ÉLES DB-n (ADR-0207) — visszaellenőrzött, de 2026-11-25 óta
#           NEM blokkol (tulaj): hiánynál jegy Bábelnek + magyar fallback; CSAK ha a tartomány fordítás-releváns fájlt érint (különben hangosan kihagyva).
# Rollback = the same script with the previously deployed SHA.
#
# Access model: the server never talks to GitHub. The dev machine pushes the named
# commit into a bare repo on the server (/opt/citoviso/repo.git); /opt/citoviso/app is
# a checkout of that repo, DETACHED at the deployed commit. `.env`, `sites/` and
# node_modules are gitignored, so checkouts never touch them. "What runs in prod?" =
# `git -C /opt/citoviso/app rev-parse HEAD` (plus the /opt/citoviso/DEPLOYED ledger).
# Restart order: console (:4600, internal canary) first and verified, THEN public (:4800).
set -u
# ⛔ PIPEFAIL — SORONKÉNT, NEM GLOBÁLISAN (mérve 2026-09-23, az éles gépen): egy `cmd | tail`
# csővezeték kilépési kódja a TAIL-é, tehát `$SSH "… | tail" || fail` SOHA nem bukik. Így
# bukhatott némán a pg_dump (üres mentés), a db:migrate (restart bukott migráció után), az
# npm install és a fordítás-kapu (GATE 5/5b). Minden blokkoló távoli csővezeték `set -o
# pipefail;`-lel indul; a helyi (`$SSH … | sort`) egy `( set -o pipefail … )` alhéjban.
# Globálisan azért nem: a `… | grep -q` mintáknál a korán kilépő grep SIGPIPE-ot okoz az
# íróban, és pipefail-lel hamis bukást adna. Őr: scripts/deploy-pipe-check.mts.

HOST=77.216.131.165
KEY="$HOME/.ssh/citoviso_hetzner"
SSH="ssh -i $KEY root@$HOST"
APP=/opt/citoviso/app
BARE=/opt/citoviso/repo.git

fail() { echo; echo "⛔ DEPLOY: ELBUKOTT — $1" >&2; exit 1; }

# ── Residue filter (ONE source: the deploy and its red test run this same pipeline) ──
# The deploy's OWN backup directory is not residue; everything else untracked in the
# tree is. Extending this exclusion is a conscious, greppable act.
RESIDUE_OK='.deploy-backup/'
RESIDUE_PIPE="sed -n 's/^?? //p' | grep -vxF '$RESIDUE_OK'"

# RED TEST — a guard that cannot go red is not a guard. Runs PURELY LOCALLY (never
# contacts prod): feeds synthetic `git status --porcelain` lines through the very
# pipeline the deploy uses, and requires the measured blind spot to be caught.
#   bash scripts/deploy-prod.sh --self-test
residue_self_test() {
  local bad=0 got
  _t() { # $1=címke  $2=bemenet  $3=elvárt kimenet
    got="$(printf '%s\n' "$2" | eval "$RESIDUE_PIPE")"
    if [ "$got" = "$3" ]; then
      echo "  ok   $1"
    else
      echo "  FAIL $1"; echo "       várt:   [$3]"; echo "       kapott: [$got]"; bad=$((bad + 1))
    fi
  }
  echo "maradvány-szűrő önteszt (a prodot NEM érinti):"
  _t "⭐ a FA GYÖKERÉBEN lévő maradvány kiderül (ez volt a mért vakfolt)" \
     '?? duplicates.ts' 'duplicates.ts'
  _t "a src/ alatti maradvány továbbra is kiderül" \
     '?? src/scratch.ts' 'src/scratch.ts'
  _t "a deploy SAJÁT mentés-mappája nem maradvány" \
     '?? .deploy-backup/' ''
  _t "vegyesen: a mentés-mappa kiesik, a két maradvány marad" \
     '?? .deploy-backup/
?? tmp-dup.mts
?? src/x.ts' 'tmp-dup.mts
src/x.ts'
  _t "módosított KÖVETETT fájl nem ide tartozik (azt a checkout-kapu fogja)" \
     ' M src/a.ts' ''
  _t "tiszta fa → semmi" '' ''
  echo
  if [ "$bad" -gt 0 ]; then
    echo "⛔ ÖNTESZT: $bad eset elbukott — a szűrő NEM azt méri, amire való." >&2
    return 1
  fi
  echo "✅ ÖNTESZT: a szűrő a fa EGÉSZÉT nézi (a gyökeret is), és csak a deploy saját mentését engedi át."
}

# ── GATE 6 — systemd-időzítők (tulaj, 2026-09-23: „amit nem tudunk kikerülni") ───────
# Az éles gép időzítőit eddig KÉZZEL telepítettük egy README alapján; egy új időzítő így
# csak egy jegyzet volt, amit a deploy nem olvasott. A programajánló két időzítő nélkül
# élesen SEMMIT nem gyűjt, miközben minden felület azt állítja, hogy igen. Innentől a
# forrás a cél-commit `deploy/systemd/targets.json`-ja: minden `prod` időzítő + a
# szolgáltatása éles alakra renderelve (`scripts/systemd-units.mts`, mérve: a kézzel
# telepített 8 egységgel BÁJTRA egyezik), telepítve, engedélyezve, és VISSZAMÉRVE.
# Nincs --skip kapcsoló: ami kihagyható, azt ki is fogják hagyni.
UNITS_TMP=""
timers_render() {
  UNITS_TMP="$(mktemp -d)"
  mkdir -p "$UNITS_TMP/src"
  ( set -o pipefail
    git archive "$SHA" deploy/systemd | tar -x -C "$UNITS_TMP/src"
  ) || fail "GATE 6: a deploy/systemd nem bontható ki a cél-commitból"
  [ -f "$UNITS_TMP/src/deploy/systemd/targets.json" ] \
    || fail "GATE 6: a cél-commitban nincs deploy/systemd/targets.json — az időzítők sorsa eldöntetlen"
  npx tsx scripts/systemd-units.mts render-prod "$UNITS_TMP/src/deploy/systemd" "$UNITS_TMP/out" > "$UNITS_TMP/names" \
    || fail "GATE 6: az időzítő-nyilvántartás hibás (npx tsx scripts/systemd-units.mts check)"
}
# Kiírja: „új|módosul|egyezik <egység>" — és bukik, ha élesen olyan citoviso-időzítő
# van ENGEDÉLYEZVE, amit a cél-commit nem deklarál prodnak (rejtett, verziózatlan futás).
timers_plan() {
  local u r l
  UNITS_CHANGED=""
  echo "── GATE 6 — systemd-időzítők (terv):"
  while read -r u; do
    l="$(sha256sum "$UNITS_TMP/out/$u" | cut -d' ' -f1)"
    r="$($SSH "sha256sum /etc/systemd/system/$u 2>/dev/null | cut -d' ' -f1" </dev/null || true)"
    if [ -z "$r" ]; then echo "     új        $u"; UNITS_CHANGED="$UNITS_CHANGED $u"
    elif [ "$r" != "$l" ]; then echo "     módosul   $u"; UNITS_CHANGED="$UNITS_CHANGED $u"
    else echo "     egyezik   $u"; fi
  done < "$UNITS_TMP/names"
  local enabled undeclared=""
  enabled="$($SSH "systemctl list-unit-files 'citoviso-*.timer' --state=enabled --no-legend 2>/dev/null | cut -d' ' -f1" </dev/null || true)"
  for u in $enabled; do grep -qxF "$u" "$UNITS_TMP/names" || undeclared="$undeclared $u"; done
  [ -z "$undeclared" ] || fail "GATE 6: élesen engedélyezett, de a repóban NEM prod-ként deklarált időzítő:$undeclared — vedd fel a deploy/systemd/targets.json-ba (prod), vagy tiltsd le élesen, tudatosan"
}
timers_install_and_verify() {
  local u t bad=""
  for u in $UNITS_CHANGED; do
    $SSH "cat > /etc/systemd/system/$u" < "$UNITS_TMP/out/$u" || fail "GATE 6: $u telepítése sikertelen"
  done
  $SSH "systemctl daemon-reload" </dev/null || fail "GATE 6: systemctl daemon-reload sikertelen"
  for t in $(grep '\.timer$' "$UNITS_TMP/names"); do
    $SSH "systemctl enable --now $t" </dev/null >/dev/null 2>&1 || fail "GATE 6: $t engedélyezése sikertelen"
  done
  # ⛔ A telepítő SAJÁT szavát nem fogadjuk el — független visszamérés, egységenként.
  echo "── GATE 6b — visszamérés (fájl-egyezés + engedélyezve + fut):"
  for u in $(cat "$UNITS_TMP/names"); do
    [ "$($SSH "sha256sum /etc/systemd/system/$u | cut -d' ' -f1" </dev/null)" = "$(sha256sum "$UNITS_TMP/out/$u" | cut -d' ' -f1)" ] \
      || bad="$bad $u(fájl-eltérés)"
  done
  for t in $(grep '\.timer$' "$UNITS_TMP/names"); do
    [ "$($SSH "systemctl is-enabled $t" </dev/null 2>/dev/null)" = "enabled" ] || bad="$bad $t(nincs engedélyezve)"
    [ "$($SSH "systemctl is-active $t" </dev/null 2>/dev/null)" = "active" ] || bad="$bad $t(nem fut)"
  done
  [ -z "$bad" ] || fail "GATE 6b: az időzítők NEM állnak úgy, ahogy a cél-commit előírja:$bad — a servicek NEM lettek újraindítva"
  echo "     ✓ $(grep -c '\.timer$' "$UNITS_TMP/names") prod időzítő telepítve, engedélyezve, fut"
}

# ── GATE 7 — a gép saját beállítása (deploy/host, 2026-12-30) ─────────────────────────
# 2026-12-29 18:13 és 12-30 05:58 UTC az éles VPS kernel-üzenet és OOM nélkül megállt; a második
# 2 óra 8 percig állt, amíg kívülről újra nem indították. Ami ez ellen véd — a kernel hang-detektorai
# pánikra (és a pánik 10 mp-es újraindításra), soft watchdog a PID 1-re, memória-plafon a user.slice-ra
# és minden citoviso-* egységre, percenkénti sar-történet, sűrűbb journal-írás —, az a gép beállítása,
# nem egy unit-fájl. Eddig ilyet kézzel állítottunk (a user.slice CPU/IO-súlya 11-26-án), és a
# 11-28-i gépváltáskor nyomtalanul elveszett. Innentől a deploy/host/files/ fája a cél-commitból
# 1:1 a gép /-ába kerül, az apply.sh élesíti (újraindítás nélkül), a verify.sh FÜGGETLENÜL méri, hogy
# érvényben is van. Bármi nem stimmel → a deploy bukik, a servicek nem indulnak újra.
HOST_TMP=""
HOST_FILES=""
HOST_CHANGED=""
host_render() {
  HOST_TMP="$(mktemp -d)"
  ( set -o pipefail
    git archive "$SHA" deploy/host 2>/dev/null | tar -x -C "$HOST_TMP"
  ) || { HOST_FILES=""; return 0; }   # older target commit: no host config of its own
  [ -d "$HOST_TMP/deploy/host/files" ] || { HOST_FILES=""; return 0; }
  HOST_FILES="$(cd "$HOST_TMP/deploy/host/files" && find . -type f | sed 's|^\./||' | sort)"
}
host_plan() {
  local f l r
  HOST_CHANGED=""
  echo "── GATE 7 — a gép beállítása (deploy/host, terv):"
  if [ -z "$HOST_FILES" ]; then echo "     a cél-commitban nincs deploy/host — kihagyva (a gépen lévő beállítás marad)"; return 0; fi
  for f in $HOST_FILES; do
    l="$(sha256sum "$HOST_TMP/deploy/host/files/$f" | cut -d' ' -f1)"
    r="$($SSH "sha256sum '/$f' 2>/dev/null | cut -d' ' -f1" </dev/null || true)"
    if [ -z "$r" ]; then echo "     új        /$f"; HOST_CHANGED="$HOST_CHANGED $f"
    elif [ "$r" != "$l" ]; then echo "     módosul   /$f"; HOST_CHANGED="$HOST_CHANGED $f"
    else echo "     egyezik   /$f"; fi
  done
}
host_install_and_verify() {
  local f bad=""
  [ -n "$HOST_FILES" ] || return 0
  for f in $HOST_CHANGED; do
    $SSH "mkdir -p \"\$(dirname '/$f')\" && cat > '/$f'" < "$HOST_TMP/deploy/host/files/$f" || fail "GATE 7: /$f írása sikertelen"
  done
  # apply.sh runs every time (idempotent): a unit it needs may have been disabled by hand since.
  $SSH "bash -s -- $HOST_CHANGED" < "$HOST_TMP/deploy/host/apply.sh" || fail "GATE 7: a gép-beállítás élesítése (apply.sh) hibázott"
  echo "── GATE 7b — visszamérés (fájl-egyezés + érvényben van):"
  for f in $HOST_FILES; do
    [ "$($SSH "sha256sum '/$f' | cut -d' ' -f1" </dev/null)" = "$(sha256sum "$HOST_TMP/deploy/host/files/$f" | cut -d' ' -f1)" ] \
      || bad="$bad /$f"
  done
  [ -z "$bad" ] || fail "GATE 7b: a gépen NEM a cél-commit beállítása áll:$bad — a servicek NEM lettek újraindítva"
  $SSH "bash -s" < "$HOST_TMP/deploy/host/verify.sh" \
    || fail "GATE 7b: a gép-beállítás nincs érvényben (lásd ✗ fent) — a servicek NEM lettek újraindítva"
}

# ── súgó-képek frissessége — 2026-12-06 óta NEM deploy-kapu (ADR-0594 felülírja az ADR-0220
# blokkoló részét; tulaj: „Állandóan ezen a Súgón bukik el mindig minden … hetente egyszer Súgó
# reconciliation”). A függvény a különálló `--kb-shot-gate` módé maradt; a heti gépi kör
# (ops/sugo/heti.sh) a kb-shot --check-committed-et közvetlenül futtatja. Az alábbi leírás a
# mérés MÓDJÁRÓL szól, amely változatlan:
# Eddig a képek elavulását csak egy WARN jelezte („view változott, screenshot nem"), és
# 2026-09-23-án mérve 4 commitolt kép már nem azt mutatta, amit a kód renderel — köztük a
# console-pricing egy MEGSZŰNT modul-nevet. Innentől a cél-commit SAJÁT worktree-jében a
# kb-shot újragyártja a képeket egy ideiglenes könyvtárba, és pixel-szinten (küszöbbel)
# összeveti a commitolt képekkel: bármely eltérés = a deploy MEGÁLL, a hiba megnevezi a
# képet és a bbox-ot. Előfeltétele a determinisztikus gyártó (kb-shot settle(), próbája:
# `npx tsx scripts/kb-shot.mts --determinism`) — nélküle a kapu zajra bukna.
# Nem csak KB-releváns diffnél fut: egy CSS- vagy fixture-változás ugyanúgy elavítja a képet.
# Csak LOKÁLIS: a prodot nem érinti (külön is futtatható: --kb-shot-gate <commit> [--full-kb-shots]).
# ⏱️ (ADR-0432) Alapból csak azt a képet gyártja újra, amelynek a bemenete (HTML, betöltött fájl,
# gyártó-kód, böngésző, betűk, commitolt PNG) eltér egy korábbi ZÖLD összevetésétől — a többi
# bizonyítottan ugyanazt adná. Kétség = újragyártás. --full-kb-shots: mind a ~70, gyorsítótár nélkül.
kb_shot_gate() { # $1 = commit sha
  local wt log rc
  wt="$(mktemp -d /tmp/kbshot-gate-XXXX)"
  log="$(mktemp /tmp/kbshot-gate-log-XXXX)"
  git worktree add -q --detach "$wt" "$1" || fail "kb-kép-kapu: cél-worktree létrehozás sikertelen"
  # A worktree-ben nincs node_modules (gitignore) — a hívó fáé kell a playwright/sharp-hoz.
  # A .env a hívó cwd-jéből töltődik (a modul-katalógus a DB-ből jön a képekhez).
  ln -s "$PWD/node_modules" "$wt/node_modules"
  # ⛔ Egy ADR-0220 előtti cél-commit kb-shot-ja NEM ismeri a --check-committed-et: a
  # kapcsolót csendben figyelmen kívül hagyva a worktree képeit írná újra, és 0-val lépne
  # ki — néma zöld. Az ilyen commit képeinek frissessége nem mérhető, tehát nem is állítható.
  if ! grep -q -- '--check-committed' "$wt/scripts/kb-shot.mts"; then
    git worktree remove -f "$wt" >/dev/null 2>&1 || true
    fail "kb-kép-kapu: a cél-commit kb-shot-ja nem tud összevetni (ADR-0220 előtti) — a súgó-képek frissessége nem igazolható"
  fi
  # A kimenet fájlba, és CSAK bukáskor ki — a zöld futás 40 sora elfedné a kapu többi sorát.
  local full=()
  [ "${FULL_KB_SHOTS:-0}" = "1" ] && full=(--full)
  npx tsx "$wt/scripts/kb-shot.mts" --check-committed "${full[@]}" >"$log" 2>&1
  rc=$?
  git worktree remove -f "$wt" >/dev/null 2>&1 || true
  if [ "$rc" -ne 0 ]; then
    sed 's/^/     /' "$log" >&2
    rm -f "$log"
    fail "kb-kép-kapu: a cél-commit súgó-képei ELAVULTAK vagy nem gyárthatók (fent: melyik kép, hol) — futtasd: npx tsx scripts/kb-shot.mts, nézd meg a képeket, commitold és landold"
  fi
  # A zöld csak a gyártó SAJÁT zöld sorával együtt igaz (rc=0 egymagában nem bizonyíték).
  local ok
  ok="$(grep -o 'mind a [0-9]* commitolt súgó-kép friss' "$log" || true)"
  if [ -z "$ok" ]; then
    sed 's/^/     /' "$log" >&2
    rm -f "$log"
    fail "kb-kép-kapu: a gyártó 0-val lépett ki, de a „friss\" sort nem írta ki — a mérés nem történt meg"
  fi
  echo "     ✓ $ok"
  grep -o '[0-9]* súgó-kép újragyártva.*' "$log" | sed 's/^/       /' || true
  rm -f "$log"
}

# ── GATE 1d — a három kiküldési sablon LERENDERELVE és megítélve (tulaj, 2026-11-24) ──────
# 11-24-én a fotó-javítás csak a parallaxon volt kipróbálva, és élesre ment, miközben a
# kapunyitás és a névből növő a galériában újra mutatta a nyitóképet. Innentől a cél-commit
# SAJÁT worktree-jében a scripts/mock-render-fixtures-check.mts 18 valós mockot (6/sablon)
# a cél-commit motorjával renderel, és a küldés előtti minőségkapuval ítél (ismétlődő kép,
# nem szállás-kép, fürdő/konyha a nyitásban, stock, törött szó, kilógó szöveg). Bármely bukás =
# a deploy MEGÁLL. Csak LOKÁLIS (külön is: --mock-render-gate <commit>).
mock_render_gate() { # $1 = commit sha
  local wt log rc model
  wt="$(mktemp -d /tmp/mockrender-gate-XXXX)"
  log="$(mktemp /tmp/mockrender-gate-log-XXXX)"
  git worktree add -q --detach "$wt" "$1" || fail "mock-render-kapu: cél-worktree létrehozás sikertelen"
  ln -s "$PWD/node_modules" "$wt/node_modules"
  if [ ! -f "$wt/scripts/mock-render-fixtures-check.mts" ]; then
    git worktree remove -f "$wt" >/dev/null 2>&1 || true
    fail "mock-render-kapu: a cél-commitban nincs scripts/mock-render-fixtures-check.mts — a három sablon renderelése nem igazolható"
  fi
  # The CLIP model is not in git (models/ is gitignored): the main tree's copy, unless set.
  model="${PHOTO_KIND_MODEL_PATH:-$HOME/citoviso/models/clip-vit-b32-vision-q8.onnx}"
  [ -f "$model" ] || { git worktree remove -f "$wt" >/dev/null 2>&1 || true; fail "mock-render-kapu: a képfelismerő modell hiányzik ($model)"; }
  PHOTO_KIND_MODEL_PATH="$model" npx tsx "$wt/scripts/mock-render-fixtures-check.mts" >"$log" 2>&1
  rc=$?
  git worktree remove -f "$wt" >/dev/null 2>&1 || true
  if [ "$rc" -ne 0 ]; then
    sed 's/^/     /' "$log" >&2
    rm -f "$log"
    fail "mock-render-kapu: a cél-commit legalább egy minta-mockja elbukott a renderelt minőségkapun (fent: melyik, miért) — ez a kód nem mehet ki"
  fi
  local ok
  ok="$(grep -o 'mind a [0-9]* minta-mock (3 sablon) tiszta' "$log" || true)"
  if [ -z "$ok" ]; then
    sed 's/^/     /' "$log" >&2
    rm -f "$log"
    fail "mock-render-kapu: az ellenőrző 0-val lépett ki, de a „tiszta\" sort nem írta ki — a mérés nem történt meg"
  fi
  echo "     ✓ $ok"
  rm -f "$log"
}

# ── GATE 1c — which paths the guide depends on, computed from the code of a commit ──
# ① every src/ file that puts a help anchor on screen (a literal `data-kb-anchor` or the
#   `helpLink("…")` helper); ② the view corpus kb-check itself reads (VIEW_GROUPS in THAT
#   commit's scripts/kb-check.mts): the files whose labels the entries quote — booking/
#   offer views carry no anchor, yet a label change there breaks the guide; ③ the fixed
#   items. One path per line, sorted. Pure git reads: works on any commit, no checkout.
kb_paths() { # $1 = commit
  {
    git grep -lE 'data-kb-anchor|helpLink\(' "$1" -- src | sed "s|^$1:||"
    git show "$1:scripts/kb-check.mts" 2>/dev/null | sed -n '/^const VIEW_GROUPS/,/^};/p' | grep -oE '"src/[^"]+"' | tr -d '"'
    printf '%s\n' src/kb kb/entries scripts/kb-check.mts
  } | sort -u
}

# RED TEST for kb_paths — in a throwaway repo (never the real one: a hook-run inherits
# GIT_DIR, so it is dropped explicitly). A fictitious anchored file MUST enter the list,
# a corpus-only file too, a file with neither must not.
kb_paths_self_test() {
  local tmp got want bad=0
  tmp="$(mktemp -d)"
  (
    unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE GIT_OBJECT_DIRECTORY
    cd "$tmp" || exit 1
    git init -q . && mkdir -p src/x scripts
    printf '%s\n' 'const a = `<a data-kb-anchor="admin.fake">?</a>`;' > src/x/fakeAnchor.ts
    printf '%s\n' 'const b = helpLink("admin.other", lang);' > src/x/viaHelper.ts
    printf '%s\n' 'export const label = "Foglalások";' > src/x/corpusOnly.ts
    printf '%s\n' 'export const nothing = 1;' > src/x/unrelated.ts
    printf '%s\n' 'const VIEW_GROUPS = {' '  tenant: [' '    "src/x/corpusOnly.ts",' '  ],' '};' > scripts/kb-check.mts
    git add -A && git -c user.name=t -c user.email=t@t commit -qm t
  ) || { echo "  FAIL kb_paths: a teszt-repó nem jött létre"; rm -rf "$tmp"; return 1; }
  got="$(unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE GIT_OBJECT_DIRECTORY; cd "$tmp" && kb_paths "$(git rev-parse HEAD)")"
  want="$(printf '%s\n' kb/entries scripts/kb-check.mts src/kb src/x/corpusOnly.ts src/x/fakeAnchor.ts src/x/viaHelper.ts | sort -u)"
  rm -rf "$tmp"
  echo "kb-útvonal-lista önteszt (hermetikus teszt-repó):"
  if [ "$got" = "$want" ]; then
    echo "  ok   ⭐ fiktív horgonyos fájl + helpLink-es + korpusz-fájl bent, a semleges kint"
  else
    echo "  FAIL kb_paths"; echo "       várt:   [$(echo $want)]"; echo "       kapott: [$(echo $got)]"; bad=1
  fi
  # The real repo at HEAD: the files the old hand list missed until 2026-09-29 are in.
  for f in src/server/bookingViews.ts src/server/offerViews.ts src/server/contactViews.ts; do
    if kb_paths HEAD | grep -qxF "$f"; then echo "  ok   HEAD: $f a listán"
    else echo "  FAIL HEAD: $f hiányzik a listáról"; bad=1; fi
  done
  [ "$bad" -eq 0 ] || { echo "⛔ ÖNTESZT: a kb-útvonal-lista NEM azt számolja, amire való." >&2; return 1; }
  echo "✅ ÖNTESZT: a kb-útvonal-lista a kódból jön (horgony + korpusz + fix tételek)."
}

[ $# -ge 1 ] || fail "használat: deploy-prod.sh <commit-ish> [--go]  ·  önteszt: --self-test"
if [ "$1" = "--self-test" ]; then
  rc=0
  residue_self_test || rc=1
  echo
  kb_paths_self_test || rc=1
  exit $rc
fi
if [ "$1" = "--kb-shot-gate" ]; then
  [ $# -ge 2 ] || fail "használat: deploy-prod.sh --kb-shot-gate <commit-ish>"
  cd "$(git rev-parse --show-toplevel)" || fail "nem git-fa"
  KSHA="$(git rev-parse --verify "$2^{commit}" 2>/dev/null)" || fail "ismeretlen commit: $2"
  case "${3:-}" in
    "") ;;
    --full-kb-shots) FULL_KB_SHOTS=1 ;;
    *) fail "ismeretlen kapcsoló: $3" ;;
  esac
  echo "── GATE 1c/kép — súgó-képek frissessége ($KSHA, csak lokál)…"
  kb_shot_gate "$KSHA"
  exit 0
fi
if [ "$1" = "--mock-render-gate" ]; then
  [ $# -ge 2 ] || fail "használat: deploy-prod.sh --mock-render-gate <commit-ish>"
  cd "$(git rev-parse --show-toplevel)" || fail "nem git-fa"
  MSHA="$(git rev-parse --verify "$2^{commit}" 2>/dev/null)" || fail "ismeretlen commit: $2"
  echo "── GATE 1d — a három kiküldési sablon lerenderelve ($MSHA, csak lokál)…"
  mock_render_gate "$MSHA"
  exit 0
fi
TARGET_REF="$1"
shift
GO=""
for arg in "$@"; do
  case "$arg" in
    --go) GO="--go" ;;
    --ignore-scrape) fail "--ignore-scrape KIVEZETVE (ADR-0497): a deploy már nem vár futó munkára és nem öli meg — nincs mit átlépni" ;;
    --full-kb-shots) fail "--full-kb-shots: a súgó-képek nem deploy-kapu (ADR-0594) — külön: deploy-prod.sh --kb-shot-gate <commit> --full-kb-shots" ;;
    *) fail "ismeretlen kapcsoló: $arg" ;;
  esac
done

cd "$(git rev-parse --show-toplevel)" || fail "nem git-fa"
git fetch origin -q || fail "git fetch origin sikertelen"
SHA="$(git rev-parse --verify "$TARGET_REF^{commit}" 2>/dev/null)" || fail "ismeretlen commit: $TARGET_REF"

# GATE 1 — only landed work deploys. An un-landed SHA is exactly the "dead session" bug.
git merge-base --is-ancestor "$SHA" origin/main \
  || fail "a $SHA NEM őse az origin/main-nek — előbb landolj (scripts/land.sh)"

# ── THE DEPLOY TOOL IS ALWAYS origin/main's (2026-11-25) ─────────────────────────
# A hotfix branch carries the deploy-prod.sh of the day it forked. 2026-11-25 21:08 (2e167ca4) its
# 30 s console canary failed a healthy deploy (console up at 33 s) — main had the 120 s wait since
# 11-16. So when this copy differs from origin/main's, origin/main's copy is run instead, with the
# same arguments, from the same tree. CIT_DEPLOY_LOCAL_SCRIPT=1 keeps this copy (testing a change
# to the deploy script itself before it lands) — loudly.
SELF_SUM="$(sha256sum "$0" | cut -d' ' -f1)"
MAIN_SUM="$(git show origin/main:scripts/deploy-prod.sh 2>/dev/null | sha256sum | cut -d' ' -f1)"
if [ "$SELF_SUM" != "$MAIN_SUM" ]; then
  if [ "${CIT_DEPLOY_LOCAL_SCRIPT:-}" = "1" ]; then
    echo "⚠️  a deploy-prod.sh ELTÉR az origin/main-étől, és CIT_DEPLOY_LOCAL_SCRIPT=1 — a helyi példány fut" >&2
  elif [ -n "${CIT_DEPLOY_REEXEC:-}" ]; then
    fail "az origin/main deploy-prod.sh-ja újraindítva sem egyezik önmagával (fetch közben mozdult a main?) — indítsd újra"
  else
    MAIN_COPY="$(mktemp -t deploy-prod-main-XXXXXX.sh)"
    git show origin/main:scripts/deploy-prod.sh >"$MAIN_COPY" || fail "az origin/main deploy-prod.sh-ja nem olvasható"
    echo "── a deploy-prod.sh ebben a fában elavult: az origin/main példánya fut ($(git log -1 --format=%h origin/main -- scripts/deploy-prod.sh))"
    CIT_DEPLOY_REEXEC=1 exec bash "$MAIN_COPY" "$TARGET_REF" "$@"
  fi
fi

# ── --go after a green dry-run of the SAME commit (2026-11-25) ───────────────────
# The dry-run's slow LOCAL render (GATE 1d) measure the target commit's
# own tree in a throwaway worktree: for the same SHA and the same deploy script they cannot measure
# anything else. Measured 11-25: the --go repeated them right after the dry-run (20:12→20:33).
# A stamp younger than DEPLOY_DRY_STAMP_HOURS (default 6) is taken over; everything else
# (scrape, migrations, timers, restart, verification) runs as before. CIT_DEPLOY_FULL=1 ignores it.
DRY_STAMP_DIR="$(git rev-parse --git-common-dir)/cit-deploy-dryrun"
DRY_STAMP_OK=""
if [ "$GO" = "--go" ] && [ "${CIT_DEPLOY_FULL:-}" != "1" ] && [ -f "$DRY_STAMP_DIR/$SHA" ]; then
  read -r st_sha st_at st_sum <"$DRY_STAMP_DIR/$SHA" || true
  st_age=$(( $(date +%s) - ${st_at:-0} ))
  if [ "${st_sha:-}" = "$SHA" ] && [ "${st_sum:-}" = "$SELF_SUM" ] && [ "$st_age" -ge 0 ] && [ "$st_age" -lt $(( ${DEPLOY_DRY_STAMP_HOURS:-6} * 3600 )) ]; then
    DRY_STAMP_OK="zöld próbafuttatás $(( st_age / 60 )) perce"
  fi
fi

echo "── cél: $SHA ($(git log -1 --format=%s "$SHA"))"

# ── GATE 4 — a deploy nem vár futó munkára, és nem veszít munkát (ADR-0497) ──────
# Mérve 2026-09-11 és 2026-11-26: a scrape a konzol GYEREKFOLYAMATA volt, a restart
# (KillMode=control-group) megölte, a csempe sorai `proc`-ban ragadtak, és senki nem
# folytatta. Ezért ez a kapu korábban MEGÁLLÍTOTTA a deployt, amíg scrape futott
# („mindig várni kell valamire”). Tulaj 2026-11-26: „a deploy prioritást élvez”.
# Most: a hosszú munka a KÜLÖN dolgozóban fut (citoviso-worker, DB-feladatsor), a
# konzol-restart nem éri el. A deploy csak JELEZ: a kódcsere ELŐTT kiteszi a jelzőt
# ($DEPLOY_MARKER) — új darab nem indul, a futó a következő adaghatáron megáll, minden
# kész adag mentve. A restart UTÁN MÉR: a dolgozó él, az új kódra állt (vagy a folyó
# lépés végén áll át), és minden megszakadt munkát átvett. Ha nem: PIROS. Az
# invariáns („a deploy nem veszít munkát”) marad, csak nem várakozással, hanem utólagos
# igazolással.
DEPLOY_MARKER=/opt/citoviso/DEPLOYING
MARKER_SET=""
SIGNAL_AT=""
scrape_gate() { # $1 = hol tartunk — TÁJÉKOZTAT, nem blokkol
  local live
  live="$($SSH "sudo -u citoviso psql -d citoviso -t -A -F'|' -c \"SELECT d.label, to_char(r.started_at,'YYYY-MM-DD HH24:MI'), coalesce(r.stats->>'phase','—') FROM scrape_run r JOIN scraper_definition d ON d.id = r.scraper_definition_id WHERE r.status='running' AND coalesce(r.heartbeat_at, r.started_at) > now() - interval '4 minutes'\"" </dev/null || true)"
  if [ -z "$live" ]; then
    echo "── GATE 4 ($1) — nem fut éles scrape"
    return 0
  fi
  echo "── GATE 4 ($1) — éles munka fut (a deploy NEM vár rá; a kódcsere előtt jelez, a futó darab az adaghatáron megáll, a restart után a dolgozó folytatja):"
  echo "$live" | sed 's/^/     · /'
}
work_gate() { # $1 = hol tartunk — TÁJÉKOZTAT: a dolgozó élő jobjai fajtánként (ADR-0513)
  local live
  live="$($SSH "sudo -u citoviso psql -d citoviso -t -A -F' ' -c \"SELECT kind, status, count(*) FROM work_job WHERE status IN ('queued','running','interrupted') GROUP BY 1,2 ORDER BY 1,2\"" </dev/null 2>/dev/null || true)"
  [ -n "$live" ] || return 0
  echo "── GATE 4 ($1) — a dolgozó élő jobjai (a deploy NEM vár rájuk; egységhatáron állnak meg, a restart után folytatódnak):"
  echo "$live" | sed 's/^/     · /'
}
# A jelzés: a kódcsere (checkout, npm install, migráció) ELŐTT. Nem vár semmire.
deploy_signal() {
  [ -n "$MARKER_SET" ] && return 0
  SIGNAL_AT="$($SSH "sudo -u citoviso psql -d citoviso -t -A -c 'select now()'" </dev/null)" || fail "GATE 4: az éles DB ideje nem olvasható"
  $SSH "date -u +%FT%TZ > $DEPLOY_MARKER && chmod 644 $DEPLOY_MARKER" </dev/null || fail "GATE 4: a deploy-jelző nem írható ($DEPLOY_MARKER)"
  MARKER_SET=1
  echo "── GATE 4 — deploy-jelző kint ($DEPLOY_MARKER): új munka nem indul, a futó darab a következő adaghatáron megáll (a deploy NEM vár)"
}
deploy_signal_clear() {
  [ -n "$MARKER_SET" ] || return 0
  $SSH "rm -f $DEPLOY_MARKER" </dev/null || echo "⚠️  a deploy-jelző nem törölhető ($DEPLOY_MARKER) — 60 perc után magától érvényét veszti" >&2
  MARKER_SET=""
}
# Egy elbukott deploy se hagyja kint a jelzőt (a dolgozó addig nem indítana munkát).
trap 'deploy_signal_clear' EXIT
# A restart UTÁN: él-e a dolgozó, átállt-e, és átvette-e a megszakadt munkát.
worker_continue_check() {
  local wait="${DEPLOY_WORKER_WAIT:-180}" i st sha draining cur pending lost legacy
  deploy_signal_clear
  $SSH "systemctl enable --now citoviso-worker" </dev/null >/dev/null 2>&1 || fail "GATE 4: a citoviso-worker nem indítható"
  echo "── GATE 4 — visszaigazolás a restart után (dolgozó él + átállt + a munka folytatódott; max ${wait}s)…"
  for i in $(seq 1 $(( (wait + 4) / 5 ))); do
    st="$($SSH "sudo -u citoviso psql -d citoviso -t -A -F'|' -c \"SELECT coalesce(code_sha,''), draining, coalesce(current_job::text,'') FROM worker_state WHERE name='main' AND beat_at > now() - interval '30 seconds'\"" </dev/null || true)"
    # EVERY job kind (ADR-0513: scrape, scout, generate, recopy — src/worker/kinds.ts): a worker job
    # still `interrupted` is not taken over yet; an ssh-started run with a spec not yet resumed either.
    pending="$($SSH "sudo -u citoviso psql -d citoviso -t -A -c \"SELECT (SELECT count(*) FROM scrape_run WHERE job IS NOT NULL AND status='failed' AND stats->>'interrupted'='true' AND resumed_at IS NULL AND finished_at >= '$SIGNAL_AT'::timestamptz) + (SELECT count(*) FROM work_job WHERE status='interrupted' AND finished_at >= '$SIGNAL_AT'::timestamptz)\"" </dev/null || echo '?')"
    IFS='|' read -r sha draining cur <<<"$st"
    if [ -n "$st" ] && [ "$sha" = "$SHA" ] && [ "$pending" = "0" ]; then
      echo "     ✓ a dolgozó él, az új kódon fut ($SHA), minden megszakadt munkát átvett (${i}×5s)"
      break
    fi
    if [ -n "$st" ] && [ "$draining" = "t" ] && [ -n "$cur" ]; then
      echo "     ✓ a dolgozó él, és a folyó lépését fejezi be a régi kódon (job $cur) — a lépés végén magától átáll; a deploy nem vár"
      break
    fi
    st=""
    sleep 5
  done
  [ -n "$st" ] || fail "GATE 4: a dolgozó ${wait}s alatt sem igazolta, hogy él és átvette a munkát (worker_state 'main' / várakozó megszakadt futás: $pending) — journalctl -u citoviso-worker"
  lost="$($SSH "sudo -u citoviso psql -d citoviso -t -A -c \"SELECT count(*) FROM scrape_run WHERE job IS NOT NULL AND status='failed' AND stats->>'interrupted'='true' AND finished_at >= '$SIGNAL_AT'::timestamptz AND job->>'resumeOutcome' IN ('gave-up','not-resumable')\"" </dev/null || echo 0)"
  [ "$lost" = "0" ] || fail "GATE 4: $lost megszakadt futást a dolgozó NEM indított újra (gave-up / not-resumable) — nézd meg: scrape_run.job->>'resumeOutcome'"
  lost="$($SSH "sudo -u citoviso psql -d citoviso -t -A -c \"SELECT count(*) FROM work_job WHERE status='failed' AND error='folytatás: gave-up' AND finished_at >= '$SIGNAL_AT'::timestamptz\"" </dev/null || echo 0)"
  [ "$lost" = "0" ] || fail "GATE 4: $lost megszakadt jobot a dolgozó feladott (MAX_RESUME_ATTEMPTS) — nézd meg: work_job.error / log"
  # What the worker carries over the deploy, per kind (info): queued / running / continued.
  $SSH "sudo -u citoviso psql -d citoviso -t -A -F' ' -c \"SELECT kind, status, count(*) FROM work_job WHERE status IN ('queued','running','interrupted') OR finished_at >= '$SIGNAL_AT'::timestamptz GROUP BY 1,2 ORDER BY 1,2\"" </dev/null 2>/dev/null \
    | sed 's/^/     · /' || true
  legacy="$($SSH "sudo -u citoviso psql -d citoviso -t -A -c \"SELECT count(*) FROM scrape_run WHERE job IS NULL AND status='failed' AND stats->>'interrupted'='true' AND finished_at >= '$SIGNAL_AT'::timestamptz\"" </dev/null || echo 0)"
  [ "$legacy" = "0" ] || echo "     ⚠️  $legacy RÉGI KÓDÚ (job-leírás nélküli) futás szakadt meg — azt csak az átállás előtti kód indította; a csempe 10 perc múlva újra nyílik"
}
scrape_gate "deploy eleje"
work_gate "deploy eleje"

# Current prod version (first sync: no .git yet).
# Read as the app owner: on citoviso-2 (2026-11-28) root gets "dubious ownership" for the
# citoviso-owned tree, the error went to /dev/null and the empty answer was taken for
# "no git yet" — the first-sync branch would then git-init a live repo and fail mid-deploy.
PROD_SHA="$($SSH "cd $APP && sudo -u citoviso git rev-parse HEAD 2>/dev/null" </dev/null || true)"
if [ -z "$PROD_SHA" ]; then
  echo "── az éles fán MÉG NINCS git (első szinkron) — a diff-alap a mért kollázs, nem egy commit"
else
  echo "── élesen most: $PROD_SHA"
  # "Already deployed" may ONLY be claimed if the tree really matches HEAD — a checkout
  # that died halfway leaves HEAD at the target with stale files behind it (measured
  # 2026-08-22 first sync: unlink failed on a root-owned file, HEAD had already moved).
  DIRTY="$($SSH "cd $APP && sudo -u citoviso git status --porcelain | grep -v '^??' | head -5" </dev/null || true)"
  if [ "$PROD_SHA" = "$SHA" ] && [ -z "$DIRTY" ]; then
    echo "── HEAD egyezik és a fa tiszta — checkout nem kell, de a migráció/restart-ellenőrzés még jár."
    SKIP_CHECKOUT=1
  elif [ "$PROD_SHA" = "$SHA" ]; then
    echo "⚠️  a HEAD egyezik, de a fa PISZKOS (félbeszakadt checkout?) — újra-checkout:"
    echo "$DIRTY"
  else
    echo "── GATE 2 — diff-before-deploy ($PROD_SHA → $SHA):"
    git diff --stat "$PROD_SHA" "$SHA" | tail -15
  fi
fi

# GATE 1b — the legal layer (ADR-0056). Two halves, because they live in two
# different places and only one of them is in git:
#   structure (routes, links, mandatory clauses) is environment-independent → local;
#   the Impresszum identity lives ONLY in the prod .env → must be read from prod.
# Checking the local env here would measure the wrong machine and pass while the
# live pages still show [KITÖLTENDŐ: …].
echo "── GATE 1b — jogi dokumentum-réteg…"
npx tsx scripts/legal-check.mts >/dev/null || fail "legal-check bukott (futtasd: npx tsx scripts/legal-check.mts)"
for v in LEGAL_ENTITY_NAME LEGAL_ENTITY_ADDRESS LEGAL_ENTITY_REG_NUMBER LEGAL_ENTITY_TAX_NUMBER LEGAL_ENTITY_EMAIL; do
  val="$($SSH "grep -E '^$v=' $APP/.env 2>/dev/null | cut -d= -f2-" </dev/null || true)"
  [ -n "$val" ] || fail "az éles .env-ből hiányzik a(z) $v — az Impresszum/ÁSZF [KITÖLTENDŐ] jelöléssel menne ki, és a fizetős kapu (termsUrl) csukva maradna"
done
echo "     ✓ szerkezet ép + az éles impresszum-adatok kitöltöttek"

# Súgó (KB) — NEM kapu (ADR-0594, tulaj 2026-12-06: „NEM ÉRDEKEL BAZDMEG A SÚGÓ!!!!! Állandóan
# ezen a Súgón bukik el mindig minden … hetente egyszer Súgó reconciliation”). Felülírja az
# ADR-0045/f deploy-kapuját (kb-check --coverage a cél-commiton + tudasbazis-or verdikt-token) és
# az ADR-0220 kép-kapuját: a deploy semmit nem futtat és semmin nem áll meg, egy sorban kiírja,
# hány súgó-releváns fájl változott. A feliratokat és a képeket a heti gépi kör egyezteti
# (ops/sugo/heti.sh), az eltérést egy kolléga-session csomagban javítja.
if [ -n "$PROD_SHA" ]; then
  KB_PATHS="$( { kb_paths "$PROD_SHA"; kb_paths "$SHA"; } | sort -u | tr '\n' ' ')"
  KB_DIFF_N="$(git diff --name-only "$PROD_SHA" "$SHA" -- $KB_PATHS 2>/dev/null | sed '/^$/d' | wc -l)"
  echo "── súgó: $KB_DIFF_N súgó-releváns fájl változott — nem kapu, a heti súgó-egyeztetés viszi (ADR-0594)"
fi

echo "── GATE 1d — a három kiküldési sablon lerenderelve (18 minta-mock, minőségkapu)…"
if [ -n "$DRY_STAMP_OK" ]; then
  echo "     ✓ a próbafuttatás mérte ugyanerre a commitra ($DRY_STAMP_OK) — nem fut újra"
else
  mock_render_gate "$SHA"
fi

# Pending migrations (prod's applied ledger vs the target commit's files).
( set -o pipefail
  $SSH "sudo -u citoviso psql -d citoviso -t -A -c 'SELECT name FROM schema_migrations'" </dev/null | sort > /tmp/deploy-applied-migs.txt
) || fail "schema_migrations nem olvasható"
git ls-tree --name-only "$SHA" migrations/ | sed 's|migrations/||' | sort > /tmp/deploy-target-migs.txt
PENDING="$(comm -13 /tmp/deploy-applied-migs.txt /tmp/deploy-target-migs.txt)"
if [ -n "$PENDING" ]; then echo "── futtatandó migrációk:"; echo "$PENDING" | sed 's/^/     /'; else echo "── nincs új migráció"; fi

timers_render
timers_plan
host_render
host_plan

if [ "$GO" != "--go" ]; then
  # The dry-run reached its end, every local gate green: the stamp lets the --go that follows skip
  # the slow LOCAL render (GATE 1d) for this SAME commit (not a stale script).
  mkdir -p "$DRY_STAMP_DIR" && printf '%s %s %s\n' "$SHA" "$(date +%s)" "$SELF_SUM" >"$DRY_STAMP_DIR/$SHA"
  echo
  echo "DRY-RUN vége. Élesítéshez (a tulaj scope-olt engedélyével): deploy-prod.sh $TARGET_REF --go"
  exit 0
fi

echo "── push a szerver bare repójába…"
$SSH "test -d $BARE || (git init --bare -q $BARE && chown -R citoviso:citoviso $BARE)" </dev/null || fail "bare repo létrehozás sikertelen"
GIT_SSH_COMMAND="ssh -i $KEY" git push -q -f "root@$HOST:$BARE" "$SHA:refs/heads/deploy" || fail "push a szerverre sikertelen"
$SSH "chown -R citoviso:citoviso $BARE" </dev/null

# GATE 4 — a jelzés a kódcsere ELŐTT (checkout, npm install, migráció): a futó darab a régi
# kódon a következő adaghatárig ér, új darab a félig cserélt fán nem indul.
deploy_signal

if [ -n "$PENDING" ]; then
  echo "── GATE 3 — pg_dump a migrációk előtt…"
  TS="$(date +%Y%m%d-%H%M%S)"
  $SSH "set -o pipefail; sudo -u citoviso pg_dump -d citoviso | gzip > /opt/citoviso/backups/db-pre-$TS.sql.gz && ls -la /opt/citoviso/backups/db-pre-$TS.sql.gz" </dev/null || fail "pg_dump sikertelen"
fi

if [ -z "${SKIP_CHECKOUT:-}" ]; then
  echo "── checkout a megnevezett commitra…"
  if [ -z "$PROD_SHA" ]; then
    $SSH "cd $APP && sudo -u citoviso git init -q && sudo -u citoviso git remote add origin $BARE" </dev/null || fail "git init az app-fán sikertelen"
  fi
  $SSH "cd $APP && sudo -u citoviso git fetch -q origin deploy && sudo -u citoviso git checkout -q -f --detach $SHA" </dev/null || fail "checkout sikertelen"
  # The claim "prod runs $SHA" is only true if the tree matches it — verify, don't assume.
  LEFT="$($SSH "cd $APP && sudo -u citoviso git status --porcelain | grep -v '^??' | head -5" </dev/null || true)"
  [ -z "$LEFT" ] || { echo "$LEFT" >&2; fail "a checkout után a fa NEM tiszta"; }
fi

echo "── maradvány-ellenőrzés (untracked, nem-ignorált fájlok a kód-fában):"
# Measured 2026-08-22: the previous version only looked inside src|assets|public|
# scripts|migrations|hooks|kb, so two scratch files sitting in the APP ROOT
# (duplicates.ts, tmp-dup.mts, from 08-20) were reported as "nincs" — the guard was
# blind to exactly the drift ADR-0053 exists to eliminate. It now scans the WHOLE
# tree; .gitignore already keeps .env/sites/node_modules out of the picture.
#
# NOT fatal, deliberately: an untracked file cannot change what runs (git does not
# track it, nothing imports it), and blocking an urgent production fix over a stray
# log would be a worse failure than a loud warning. It must be IMPOSSIBLE TO MISS,
# not impossible to proceed past.
RESIDUE="$($SSH "cd $APP && sudo -u citoviso git status --porcelain | $RESIDUE_PIPE \
  | tr '\n' '\0' | xargs -0 -r ls -ldh --time-style=long-iso" </dev/null || true)"
if [ -z "$RESIDUE" ]; then
  echo "     nincs"
else
  echo "     ⚠️  IDEGEN FÁJL(OK) az éles kód-fában — nem a deployolt commitból valók:"
  echo "$RESIDUE" | sed 's/^/       /'
  echo "     Nem futnak (a git nem követi őket), de a fa nem tiszta. Vagy commitold"
  echo "     őket a mainre, vagy töröld a szerverről — a dátum megmondja, melyik kell."
fi

echo "── npm install (zár-egyezésig)…"
$SSH "set -o pipefail; cd $APP && sudo -u citoviso npm install --no-audit --no-fund 2>&1 | tail -2" </dev/null || fail "npm install sikertelen"

echo "── migrációk…"
$SSH "set -o pipefail; cd $APP && sudo -u citoviso npm run db:migrate 2>&1 | tail -8" </dev/null || fail "migráció HIBA — a servicek NEM lettek újraindítva"

# ── GATE 5 — fordítás-frissesség az ÉLES adatbázison (ADR-0207) ───────────────
# A védelem eddig pre-commit kapu volt, ami a DEV adatbázist mérte — a kár viszont
# ITT keletkezik: a `kbPacks.ts` kimondja, hogy „a stale translation still serves",
# MAGYAR FALLBACK NINCS, tehát az érintett tulaj a régi (esetleg hibás) súgót olvassa.
# Az egyetlen éles védelem eddig egy boot-idejű `void (async …)` önjavítás volt:
# nem várta meg senki, a bukását nem ellenőrizte senki, és a forgalom megindulása
# UTÁN futott. Itt viszont egy fa van, nincs versenytárs, és meg tudjuk várni.
#
# ⭐ TARTOMÁNY-SZŰKÍTETT: ha a deployolt tartomány egyetlen fordítás-releváns fájlt
# sem érint, a kapu HANGOSAN kihagyja magát (ugyanaz az elv, mint a GATE 1c-nél).
# ⛔ A kapu NEM fordít (ADR-0412, tulaj 2026-10-27): Bábel commitolt magját (src/i18n/babel/)
# teszi az éles DB-re, és bukik, ha utána is hiány marad — a hiányt Bábel fordítja, nem az API.
if [ -n "$PROD_SHA" ] && git diff --name-only "$PROD_SHA" "$SHA" 2>/dev/null \
     | grep -qE '^kb/entries/|^src/i18n/catalog\.json$|^src/i18n/babel/'; then
  NEEDS_I18N=1
elif [ -z "$PROD_SHA" ]; then
  NEEDS_I18N=1   # első sync: nincs mihez diffelni, ezért frissítünk
elif ! $SSH "cd $APP && sudo -u citoviso npx tsx scripts/i18n-pack-status.mts >/dev/null 2>&1" </dev/null; then
  # ⛔ Mérve 2026-09-30: a HEAD-egyező újrafuttatásnál (üres diff) a kapu kimaradt, miközben
  # az éles csomagból 7 string hiányzott. Az éles fedettség (ensure NÉLKÜL, csak olvas) is kiváltó.
  NEEDS_I18N=1
else
  NEEDS_I18N=0
fi

if [ "$NEEDS_I18N" = "0" ]; then
  echo "── GATE 5 — fordítás: nincs fordítás-releváns változás a tartományban ✓ (kihagyva)"
else
  echo "── GATE 5 — fordítás-frissítés az éles adatbázison (hiány = jegy Bábelnek, nem állít meg)…"
  # On failure the measured gap becomes a ticket in Bábel's inbox; ~/rc-briefs/watch/babel-watch.py
  # hands it to his session (owner 2026-10-28: translation events trigger Bábel).
  GATE5_OUT="$($SSH "set -o pipefail; cd $APP && sudo -u citoviso npx tsx scripts/i18n-pack-status.mts --ensure 2>&1 | tail -12" </dev/null)"
  GATE5_RC=$?
  echo "$GATE5_OUT"
  [ "$GATE5_RC" = "0" ] || {
    mkdir -p "$HOME/babel/beerkezo" \
      && printf '# Deploy elbukott a GATE 5-ön — %s (%s)\n\nAz éles csomag a magod alkalmazása után is hiányos:\n\n```\n%s\n```\n\nA deploy ettől NEM állt meg (tulaj 2026-11-25): a hiányzó sorok élesen magyarul látszanak. Fordítsd le a hiányt (babel-pack.mts export/kb-export <nyelv>, az élesen hiányzó sorokat a munka/prod-*-hiany.json mintájára méred), land, és a következő deploy viszi ki.\n' \
        "$SHA" "$(date '+%F %T')" "$GATE5_OUT" > "$HOME/babel/beerkezo/$(date +%F-%H%M)-deploy-gate5.md"
    echo "⚠️⚠️ GATE 5: a nyelvi csomag HIÁNYOS a Bábel-mag után is — a deploy MEGY TOVÁBB, a hiány magyarul (fallback) jelenik meg, amíg Bábel le nem fordítja (jegy: ~/babel/beerkezo/; tulaj 2026-11-25: fordítás nem állíthatja meg az élesítést)" >&2
    I18N_NOTE=" i18n-gap"
  }
  # ⛔ A frissítő SAJÁT szavát nem fogadjuk el: független méréssel igazoljuk. Egy
  # „lefutottam" ág, ami nem bizonyít, pontosan az a hamis zöld, amitől ez a kapu véd.
  echo "── GATE 5b — visszaellenőrzés (független mérés)…"
  if ! GATE5B_OUT="$($SSH "set -o pipefail; cd $APP && sudo -u citoviso npx tsx scripts/kb-translation-coverage-check.mts 2>&1 | tail -12" </dev/null)"; then
    echo "$GATE5B_OUT"
    mkdir -p "$HOME/babel/beerkezo" \
      && printf '# Deploy GATE 5b: elavult fordítás maradt élesen — %s (%s)\n\nA deploy ettől NEM állt meg (tulaj 2026-11-25); a független mérés kimenete:\n\n```\n%s\n```\n\nFordítsd le, land, és a következő deploy viszi ki.\n' \
        "$SHA" "$(date '+%F %T')" "$GATE5B_OUT" > "$HOME/babel/beerkezo/$(date +%F-%H%M)-deploy-gate5b.md"
    echo "⚠️⚠️ GATE 5b: a frissítés után is maradt elavult fordítás — a deploy MEGY TOVÁBB, jegy Bábelnek (~/babel/beerkezo/)" >&2
    I18N_NOTE=" i18n-gap"
  else
    echo "$GATE5B_OUT"
  fi
fi

# GATE 6 — az időzítők a restart ELŐTT állnak fel: ha nem, a servicek nem indulnak újra.
timers_install_and_verify
# GATE 7 — a gép beállítása (memória-plafon, hang-pánik, watchdog, sar) szintén a restart előtt.
host_install_and_verify

# Tájékoztatás a restart előtt: mi fut most (a konzol-restart ezt NEM éri el — a dolgozóban fut).
scrape_gate "közvetlenül a restart előtt"

echo "── restart: console (belső kanári) → verify → public…"
# tsx cold-start needs ~6s idle, but ~40s under load (2026-11-16: load 12.9, public up
# at 40s, the old 30s window failed a healthy deploy). Poll up to DEPLOY_WAIT_SECS (default 120).
WAIT_SECS="${DEPLOY_WAIT_SECS:-120}"
WAIT_TRIES=$(( (WAIT_SECS + 1) / 2 ))
wait_port() { # $1=port $2=path $3=expected-prefix
  $SSH "for i in \$(seq 1 $WAIT_TRIES); do C=\$(curl -s -o /dev/null -w '%{http_code}' http://localhost:$1$2); case \$C in $3*) echo \":$1 → \$C (\$((i*2))s)\"; exit 0;; esac; sleep 2; done; echo \":$1 → \$C ${WAIT_SECS}s után\"; exit 1" </dev/null
}
$SSH "systemctl restart citoviso-console" </dev/null || fail "console restart parancs hibázott"
wait_port 4600 /leads 3 || fail "console nem jött vissza — public NEM lett bántva"
worker_continue_check
$SSH "systemctl restart citoviso-public" </dev/null || fail "public restart parancs hibázott"
wait_port 4800 / 200 || fail "public nem jött vissza"
$SSH "journalctl -u citoviso-console -u citoviso-public --since '-2 min' -p err --no-pager -q" </dev/null

# Version ledger on the machine + audit tag on GitHub.
TS="$(date +%Y%m%d-%H%M)"
$SSH "echo \"$(date '+%F %T') deployed=$SHA prev=${PROD_SHA:-none} tag=prod/$TS${I18N_NOTE:-}\" >> /opt/citoviso/DEPLOYED" </dev/null
git tag -f "prod/$TS" "$SHA" && GIT_SSH_COMMAND="ssh" git push -q origin "prod/$TS" || echo "⚠️  tag-push nem ment — a DEPLOYED ledger attól még hiteles"

echo
echo "✅ DEPLOY KÉSZ: éles = $SHA (tag prod/$TS). Visszagörgetés: deploy-prod.sh ${PROD_SHA:-<előző sha>} --go"
