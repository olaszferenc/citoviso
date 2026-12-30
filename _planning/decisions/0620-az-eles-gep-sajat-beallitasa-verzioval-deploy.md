## ADR-0620 — Az éles gép saját beállítása verzióval (deploy/host, GATE 7): fagyás → magától újraindul, memória-plafon, sar-történet

**Dátum:** 2026-12-30 · **Döntött:** a Production-koordinátor briefje (`~/rc-briefs/eles-fagyas-mentes.md`) ·
**Állapot:** kód kész; élesen a következő deployjal (GATE 7) kerül fel · **Visszafordíthatóság:** 🔄 (a fájl törlése + deploy, ill. `sysctl`/`daemon-reexec`)

### Kiváltó

2026-12-29 18:13 és 12-30 05:58 UTC az éles VPS (citoviso-2) kétszer megállt. A journal mindkétszer hirtelen ér véget —
kernel-üzenet, OOM, hung-task nincs. Az első után 26 mp-en belül új boot (a képfájl `kernel.panic = 10`-e: pánik → újraindulás),
a második 2 óra 8 percig állt, amíg kívülről újra nem indították. Memória-/I/O-történet nem volt (a sysstat ki volt kapcsolva),
egységenként memória-plafon sem; a user.slice 11-26-i CPU/IO-súlya a 11-28-i gépváltáskor elveszett, mert kézi beállítás volt.

### Döntés

1. **A gép beállítása a repóban él** (`deploy/host/files/` → `/`), és a `deploy-prod.sh` **GATE 7**-je telepíti (csak ami eltér),
   az `apply.sh` újraindítás nélkül érvénybe teszi, a `verify.sh` függetlenül méri. Nem stimmel → a deploy a restart ELŐTT bukik.
   Élesen kézzel ilyet nem állítunk (a következő deploy visszaírja).
2. **Fagyás ne tartson órákig:** oops / soft lockup (40 mp) / 5 perces D-állapot → pánik → 10 mp → újraindulás; softdog + a PID 1
   2 perces watchdogja (ha a gép annyira éhezik, hogy a PID 1 sem fut, újraindul).
3. **Egy elszabadult futás egyedül haljon meg:** minden `citoviso-*` egység MemoryMax 8G (előtag-drop-in), az ssh-s munka
   (user.slice) CPU/IO-súly 10, MemoryHigh 6G, MemoryMax 8G.
4. **A következő fagyásnál legyen bizonyíték:** sar percenként, journal 30 mp-enként lemezre. Ha a következő fagyás előtt a memória
   és a lapozás normális, a hiba a szolgáltatónál van (Contabo-jegy), nem nálunk.

### Elvetett

- earlyoom / systemd-oomd: csomag-telepítés kellene az élesre, a deploy pedig fájlt és verziót visz; a plafonok + watchdog ugyanazt fedik.
- A swap növelése: a fagyás oka nem bizonyítottan memória; nagyobb swap a lassú halált nyújtaná.
